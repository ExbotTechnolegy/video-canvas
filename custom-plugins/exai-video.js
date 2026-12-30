/**
 * EXAI 视频协议插件（video-canvas 协议插件契约 v1）。
 *
 * 对接 EXAI 的视频生成接口（渠道 base_url 填 https://ai.exrobottech.com，不带路径）：
 *   - 上传素材：POST /v1/files，multipart 字段 file，返回 { data: { url } }
 *   - 提交：POST /api/v1/video/generation，返回 { data: { task_id, task_status, urls } }
 *   - 轮询：GET /api/v1/task/{task_id}，task_status 为 queued / running / succeeded / failed / canceled / expired
 *   - 成功后成片地址在 data.urls[0]，平台 worker 会下载并转存到自己的素材库
 *
 * 鉴权：bearer，渠道 Key 由宿主按 Authorization: Bearer 注入。
 * 适用模型：EXAI 的 Seedance 2.0 / 2.5、HappyWan / HappyWan Prime（模型 ID 填上游完整 ID）。
 * 生成方式：t2v 文生、i2v 首帧/首尾帧、omni 全能参考（图片 / 视频 / 音频）。
 * 素材逐个上传到 EXAI 的 /v1/files 换临时 URL；一个任务最多合计 16 个素材（准备阶段请求上限），
 * 模型的参考素材数量合计不要配得比 16 更大。
 *
 * 写法说明：goja 只保证 ES5.1 + 部分 ES6，所以这里用 var / function，不用可选链与空值合并。
 */

var GENERATION_PATH = "/api/v1/video/generation";
var FILE_PATH = "/v1/files";
var TASK_PATH = "/api/v1/task/";
var MAX_PREPARE_FILES = 16;

module.exports = {
  meta: {
    apiVersion: 1,
    key: "exai-video",
    name: "EXAI · 视频（Seedance / HappyWan）",
    version: "1.0.0",
    vendor: "exai",
    description: "EXAI 视频生成：Seedance / HappyWan，文生、首帧、首尾帧、全能参考（异步提交 + 轮询）",
    auth: { type: "bearer" },
    endpoints: {
      video: { mode: "async", method: "POST", path: GENERATION_PATH },
    },
    poll: { firstDelay: 10, interval: 5, maxInterval: 20, jitter: 0.2 },
  },

  // 宿主按顺序逐个执行，一次只传一个文件。顺序必须与 parsePrepareResponses 中的 allRefs 一致。
  buildPrepareRequests: function (ctx) {
    var refs = allRefs(ctx.input || {});
    if (refs.length > MAX_PREPARE_FILES) {
      throw new Error("EXAI 素材上传一次最多 " + MAX_PREPARE_FILES + " 个，当前 " + refs.length + " 个");
    }
    var requests = [];
    for (var i = 0; i < refs.length; i++) {
      requests.push({
        method: "POST",
        path: FILE_PATH,
        multipart: { parts: [{ name: "file", fileRef: refs[i] }] },
        timeout: 120,
      });
    }
    return requests;
  },

  parsePrepareResponses: function (ctx, resps) {
    var refs = allRefs(ctx.input || {});
    var files = {};
    for (var i = 0; i < refs.length; i++) {
      var body = objectOf(resps[i] && resps[i].body);
      if (providerCodeFailed(body)) {
        throw new Error("EXAI 上传素材失败：" + firstText(body));
      }
      var container = objectOf(body.data);
      if (isEmpty(container)) {
        container = objectOf(objectOf(body.Result).data);
      }
      if (isEmpty(container)) {
        container = body;
      }
      var url = container.url || container.Url || objectOf(container.file).url;
      if (typeof url !== "string" || url === "") {
        throw new Error("EXAI 上传素材的响应没有 url");
      }
      files[refs[i]] = url;
    }
    return { files: files };
  },

  buildSubmitRequest: function (ctx) {
    var input = ctx.input || {};
    var files = (ctx.prepared && ctx.prepared.files) || {};
    var media = mediaContent(input, files);
    var body = {
      model: ctx.model.upstreamModel,
      content: media.content,
    };
    if (media.hasFrames) {
      // Seedance 使用首帧/尾帧时 ratio 必须是 adaptive；其余情况保留用户选择的画幅。
      body.ratio = "adaptive";
    } else if (typeof input.aspect_ratio === "string" && input.aspect_ratio !== "") {
      var ratio = input.aspect_ratio;
      // HappyWan 的 adaptive 必须搭配参考视频，没有视频时不发，让上游用默认 16:9。
      if (!(ratio === "adaptive" && isHappyWan(ctx) && media.videoCount === 0)) {
        body.ratio = ratio;
      }
    }
    if (typeof input.resolution === "string" && input.resolution !== "") {
      body.resolution = input.resolution.toLowerCase();
    }
    if (typeof input.duration === "number" && input.duration > 0) {
      body.duration = input.duration;
    }
    if (typeof input.generate_audio === "boolean") {
      body.generate_audio = input.generate_audio;
    }
    if (typeof input.watermark === "boolean") {
      body.watermark = input.watermark;
    }
    if (typeof input.output_format === "string" && input.output_format !== "") {
      body.output_format = input.output_format;
    }
    if (typeof input.omni_reference_task_type === "string" && input.omni_reference_task_type !== "") {
      body.omni_reference_task_type = input.omni_reference_task_type;
      if (input.omni_reference_task_type === "extend") {
        body.ratio = "adaptive";
      }
    }
    return { method: "POST", path: GENERATION_PATH, json: body, timeout: 60 };
  },

  parseSubmitResponse: function (ctx, resp) {
    var body = objectOf(resp.body);
    if (providerCodeFailed(body)) {
      return { immediate: failed(firstText(body), errorCode(body)) };
    }
    var data = objectOf(body.data);
    if (typeof data.task_id !== "string" || data.task_id === "") {
      if (firstText(body)) {
        return { immediate: failed(firstText(body), errorCode(body)) };
      }
      throw new Error("EXAI 提交响应没有 task_id");
    }
    return { providerTaskId: data.task_id };
  },

  buildQueryRequest: function (ctx) {
    return {
      method: "GET",
      path: TASK_PATH + encodeURIComponent(ctx.task.providerTaskId),
      timeout: 30,
    };
  },

  parseQueryResponse: function (ctx, resp) {
    var body = objectOf(resp.body);
    if (providerCodeFailed(body)) {
      return failed(firstText(body), errorCode(body));
    }
    var data = objectOf(body.data);
    var status = String(data.task_status || "").toLowerCase();
    if (status === "succeeded" || status === "success") {
      var urls = listOf(data.urls);
      var url = typeof urls[0] === "string" && urls[0] !== "" ? urls[0] : "";
      if (!url && typeof data.url === "string") {
        url = data.url;
      }
      if (!url) {
        return failed("EXAI 返回成功，但没有视频地址", "missing_video_url");
      }
      var output = { type: "url", url: url, media_type: "video", mime: "video/mp4" };
      return { status: "succeeded", progress: 100, outputs: [output] };
    }
    if (status === "failed" || status === "canceled" || status === "cancelled" || status === "expired") {
      return failed(taskErrorMessage(data, body) || ("EXAI 任务失败（" + status + "）"), errorCode(data) || status);
    }
    if (status === "pending" || status === "queued") {
      return { status: "queued" };
    }
    var res = { status: "running" };
    var progress = Number(data.progress);
    if (isFinite(progress) && progress >= 0) {
      res.progress = progress;
    }
    return res;
  },

  classifyError: function (ctx, resp) {
    var body = objectOf(resp.body);
    var message = firstText(body) || String(resp.text || "").slice(0, 300);
    var code = errorCode(body);
    var cls = classifyText(code + " " + message);
    if (!cls) {
      if (resp.status === 402) {
        cls = "provider_balance";
      } else if (resp.status === 429 || resp.status >= 500) {
        cls = "retryable";
      } else {
        cls = "terminal";
      }
    }
    if (!message && !code) {
      return { "class": cls, message: "EXAI 返回 HTTP " + resp.status };
    }
    var result = { "class": cls, message: message || code };
    if (code) {
      result.code = code;
    }
    return result;
  },
};

// 文本在前，参考素材在后；只有 i2v 的 1~2 张图片走首帧 / 尾帧，其余都按参考素材。
function mediaContent(input, files) {
  var images = listOf(input.images);
  var videos = listOf(input.videos);
  var audios = listOf(input.audios);
  var op = String(input.op || "t2v");
  var hasFrames = op === "i2v" && images.length > 0 && images.length <= 2 && videos.length === 0 && audios.length === 0;
  var content = [];
  var prompt = typeof input.prompt === "string" ? input.prompt : "";
  if (prompt !== "") {
    content.push({ type: "text", text: prompt });
  }
  for (var i = 0; i < images.length; i++) {
    var role = "reference_image";
    if (hasFrames) {
      role = i === 0 ? "first_frame" : "last_frame";
    }
    content.push({
      type: "image_url",
      role: role,
      image_url: { url: uploadedUrl(images[i], files) },
    });
  }
  for (var v = 0; v < videos.length; v++) {
    content.push({
      type: "video_url",
      role: "reference_video",
      video_url: { url: uploadedUrl(videos[v], files) },
    });
  }
  for (var a = 0; a < audios.length; a++) {
    content.push({
      type: "audio_url",
      role: "reference_audio",
      audio_url: { url: uploadedUrl(audios[a], files) },
    });
  }
  return {
    content: content,
    hasFrames: hasFrames,
    videoCount: videos.length,
  };
}

function uploadedUrl(ref, files) {
  var url = files[ref];
  if (typeof url !== "string" || url === "") {
    throw new Error("缺少素材上传结果：" + ref);
  }
  return url;
}

function isHappyWan(ctx) {
  var model = ctx && ctx.model && ctx.model.upstreamModel ? String(ctx.model.upstreamModel) : "";
  return /happywan/i.test(model);
}

function allRefs(input) {
  return listOf(input.images).concat(listOf(input.videos), listOf(input.audios));
}

function listOf(v) {
  return Object.prototype.toString.call(v) === "[object Array]" ? v : [];
}

function objectOf(v) {
  return v && typeof v === "object" && Object.prototype.toString.call(v) !== "[object Array]" ? v : {};
}

function isEmpty(v) {
  for (var k in v) {
    if (Object.prototype.hasOwnProperty.call(v, k)) {
      return false;
    }
  }
  return true;
}

function providerCodeFailed(body) {
  if (!body || body.code === undefined || body.code === null || body.code === "") {
    return false;
  }
  var n = Number(body.code);
  if (isFinite(n)) {
    return n !== 0 && n !== 200;
  }
  return !/^(success|ok)$/i.test(String(body.code));
}

function errorCode(body) {
  if (!body) {
    return "";
  }
  var err = body.error;
  if (err && typeof err === "object" && err.code !== undefined && err.code !== null && err.code !== "") {
    return String(err.code);
  }
  if (body.code !== undefined && body.code !== null && body.code !== "") {
    return String(body.code);
  }
  return "";
}

// 从 EXAI 的几种错误体里取一段可读的文案。
function firstText(body) {
  if (!body || typeof body !== "object") {
    return "";
  }
  var err = body.error;
  if (typeof err === "string" && err !== "") {
    return err;
  }
  if (err && typeof err === "object") {
    if (typeof err.message === "string" && err.message !== "") {
      return err.message;
    }
    if (typeof err.msg === "string" && err.msg !== "") {
      return err.msg;
    }
  }
  var keys = ["message", "msg", "fail_reason", "detail"];
  for (var i = 0; i < keys.length; i++) {
    if (typeof body[keys[i]] === "string" && body[keys[i]] !== "") {
      return body[keys[i]];
    }
  }
  return "";
}

function taskErrorMessage(data, body) {
  var msg = firstText(data);
  if (msg) {
    return msg;
  }
  return firstText(body);
}

// 审核 / 余额 / 限流关键词；返回空串时由调用方按 HTTP 状态兜底。
function classifyText(text) {
  var s = String(text || "").toLowerCase();
  if (/sensitive|moderation|contentsecurity|content[ _-]?policy|violat|违规|审核|敏感/.test(s)) {
    return "moderation";
  }
  if (/overdue|insufficient|balance|quota|credit|欠费|余额|额度/.test(s)) {
    return "provider_balance";
  }
  if (/ratelimit|rate limit|overloaded|too many requests|限流|过载/.test(s)) {
    return "retryable";
  }
  return "";
}

function failed(message, code) {
  var cls = classifyText((code || "") + " " + (message || "")) || "terminal";
  var err = { "class": cls, message: String(message || "EXAI 任务失败") };
  if (code) {
    err.code = String(code);
  }
  return { status: "failed", error: err };
}

/**
 * EXAI Gemini 生图协议插件（video-canvas 协议插件契约 v1）。
 *
 * 对接 EXAI 的 Gemini 原生接口：
 *   POST /v1beta/models/{model}:generateContent
 *   鉴权请求头：x-goog-api-key（由宿主注入）
 *
 * 只做文生图（t2i）。请求会带 X-Temporary-Image-URL: 1，让 EXAI 在
 * candidates[].content.parts[] 里额外返回 temporary_url（1 小时有效）；
 * 插件优先用这个 URL 作为图片产物，由宿主下载并转存到本地素材库。
 * 若上游响应只有 inlineData（base64），本契约无法直接落库，会返回明确失败信息。
 *
 * 写法说明：goja 只保证 ES5.1 + 部分 ES6，所以用 var / function，不用可选链与空值合并。
 */

var MODELS_PATH = "/v1beta/models/";
var SUFFIX = ":generateContent";

module.exports = {
  meta: {
    apiVersion: 1,
    key: "exai-gemini-image",
    name: "EXAI · Gemini 生图",
    version: "1.0.0",
    vendor: "exai",
    description: "EXAI Gemini 原生接口图片生成（文生图，同步）",
    auth: { type: "header", name: "x-goog-api-key" },
    endpoints: {
      image: { mode: "sync", method: "POST", path: "/v1beta/models/{model}:generateContent" },
    },
  },

  buildSubmitRequest: function (ctx) {
    var input = ctx.input || {};
    var prompt = typeof input.prompt === "string" ? input.prompt : "";
    if (prompt.trim() === "") {
      throw new Error("Gemini 生图需要提示词");
    }
    var size = "1K";
    if (typeof input.size === "string" && input.size !== "") {
      size = input.size;
    } else if (typeof input.image_size === "string" && input.image_size !== "") {
      size = input.image_size;
    }
    var body = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ["IMAGE"],
        candidateCount: 1,
        imageConfig: { imageSize: size },
      },
    };
    return {
      method: "POST",
      path: MODELS_PATH + encodeURIComponent(ctx.model.upstreamModel) + SUFFIX,
      headers: { "X-Temporary-Image-URL": "1" },
      json: body,
      timeout: 120,
    };
  },

  parseSubmitResponse: function (ctx, resp) {
    var body = objectOf(resp.body);
    if (body.error) {
      return { immediate: failure("Gemini 生图失败：" + errorText(body), false) };
    }
    var candidates = arrayOf(body.candidates);
    var urls = [];
    var sawInline = false;
    var finishReason = "";
    for (var i = 0; i < candidates.length; i++) {
      var candidate = objectOf(candidates[i]);
      if (!finishReason && typeof candidate.finishReason === "string") {
        finishReason = candidate.finishReason;
      }
      var parts = arrayOf(objectOf(candidate.content).parts);
      for (var j = 0; j < parts.length; j++) {
        var part = objectOf(parts[j]);
        var inline = objectOf(part.inlineData || part.inline_data);
        if (typeof inline.data === "string" && inline.data !== "") {
          sawInline = true;
        }
        var tempUrl = part.temporary_url || part.temporaryUrl;
        if (typeof tempUrl === "string" && tempUrl !== "" && urls.indexOf(tempUrl) < 0) {
          urls.push(tempUrl);
        }
      }
    }
    if (urls.length === 0) {
      var reason = finishReason ? "（finishReason: " + finishReason + "）" : "";
      if (sawInline) {
        return {
          immediate: failure("Gemini 生图返回了内联图片但没有 temporary_url" + reason, false),
        };
      }
      return {
        immediate: failure("Gemini 生图没有返回图片" + reason, isModerationFinish(finishReason)),
      };
    }
    var outputs = [];
    for (var k = 0; k < urls.length; k++) {
      outputs.push({ type: "url", url: urls[k], media_type: "image", mime: "image/png" });
    }
    return { immediate: { status: "succeeded", outputs: outputs } };
  },
};

function objectOf(v) {
  return v && typeof v === "object" && Object.prototype.toString.call(v) !== "[object Array]" ? v : {};
}

function arrayOf(v) {
  return Object.prototype.toString.call(v) === "[object Array]" ? v : [];
}

function errorText(body) {
  var err = objectOf(body.error);
  if (typeof err.message === "string" && err.message !== "") {
    return err.message;
  }
  if (typeof body.error === "string" && body.error !== "") {
    return body.error;
  }
  if (typeof body.message === "string" && body.message !== "") {
    return body.message;
  }
  return "上游返回了错误";
}

function isModerationFinish(reason) {
  return /SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION|IMAGE_SAFETY|IMAGE_PROHIBITED/i.test(String(reason || ""));
}

function failure(message, moderation) {
  var result = { status: "failed", error: { "class": moderation ? "moderation" : "terminal", message: message } };
  if (moderation) {
    result.error.code = "content_filtered";
  }
  return result;
}

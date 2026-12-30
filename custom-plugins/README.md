# 自定义协议插件

## EXAI 视频（`exai-video.js`）

对接 EXAI（<https://ai.exrobottech.com>）的视频生成接口，遵循 video-canvas 协议插件契约 v1。

- 渠道：`base_url` 填 `https://ai.exrobottech.com`（不带 `/v1`），API Key 填 EXAI 控制台「视频模型」分组 Key
- 鉴权：Bearer，由宿主注入
- 接口：
  - `POST /v1/files`：上传参考素材（multipart，字段 `file`），换临时 URL
  - `POST /api/v1/video/generation`：提交异步任务
  - `GET /api/v1/task/{task_id}`：轮询任务，成功后成片地址在 `data.urls[0]`
- 适用上游模型：`volc05/seedance-2-5-tj`、`volc05/seedance-2-0-tj`、`volc05/seedance-2-0-fast-tj`、
  `volc05/seedance-2-0-mini-tj`、`happywan-tj`、`happywan-prime-tj`、`kling-4.5-preview-tj`
  （在 video-canvas 模型配置里按上游 ID 填写；可灵走 EXAI 的 `default` 分组 Key）

支持的输入（以模型的能力配置为准）：

- `op`: `t2v` 文生 / `i2v` 首帧或首尾帧 / `omni` 全能参考
- 参考素材：`images` / `videos` / `audios`
  - `i2v` 且只带 1–2 张图、没有视频/音频时：按首帧（1 张）或首帧+尾帧（2 张）传
  - 其他情况：全部按参考图 / 参考视频 / 参考音频传
- 参数：`aspect_ratio`、`resolution`、`duration`、`generate_audio`、`watermark`、`output_format`、`omni_reference_task_type`

注意：

- 所有参考素材会先逐个上传到 EXAI 的 `/v1/files`。宿主准备阶段最多 16 个请求，所以模型的
  `capabilities.refs` 三类的 `max` 合计不要超过 16。
- 例如 Seedance 2.5 可以配 10 图 + 3 视频 + 3 音频；Seedance 2.0 可配 9 图 + 3 视频 + 3 音频；
  HappyWan 也按合计 16 内配置。
- 使用首帧/尾帧时插件会把 `ratio` 固定成 `adaptive`（EXAI 要求）；HappyWan 没有参考视频时不发
  `adaptive`，让上游使用默认画幅。
- 一个任务只接受一个渠道 Key。若 Key 无效，EXAI 返回 401，先检查 Key 是否属于视频模型分组。

安装方式：后台「AI 配置 → 插件 → 上传插件」上传 `exai-video.js`，然后在渠道里填地址和 Key，
新建视频模型时选 `EXAI · 视频（Seedance / HappyWan）` 1.0.0 并配置能力与定价。

## EXAI Gemini 生图（`exai-gemini-image.js`）

对接 EXAI 的 Gemini 原生生图接口（`POST /v1beta/models/{model}:generateContent`），只做文生图。

- 渠道：`base_url` 填 `https://ai.exrobottech.com`，API Key 填 EXAI 控制台「Gemini-生图」(`gemini-image`) 分组 Key
- 鉴权：请求头 `x-goog-api-key`，由宿主注入
- 请求：`contents[].parts[].text` 传提示词；`generationConfig.responseModalities = ["IMAGE"]`，
  `candidateCount = 1`，`imageConfig.imageSize` 由模型的 `size` 参数传入（默认 `1K`）
- 响应：带 `X-Temporary-Image-URL: 1` 请求头，读取 `candidates[].content.parts[].temporary_url`
  （1 小时有效）作为图片产物，由宿主下载并转存到本地素材库；插件不直接接收内联 base64
- 适用上游模型：`gemini-3.1-flash-image`、`gemini-3-pro-image`、`gemini-nano-banana-2.1`、`gemini-nano-banana-3`

安装方式：上传 `exai-gemini-image.js`，在模型里选 `EXAI · Gemini 生图` 1.0.0，把渠道指向 Gemini-生图分组即可。

# 粒子蓝鲸 · Particle Blue Whale

基于 Three.js + MediaPipe Hands 的交互式数字艺术作品：用上万发光粒子勾勒蓝鲸形态，通过摄像头识别手势，让鲸鱼像宠物一样缓慢跟随你的手。

## 直接运行（无需安装、无需联网）

**双击 `index.html` 即可**，Chrome 打开就能看到粒子蓝鲸。

- 拖动鼠标：旋转视角
- 滚轮：缩放
- 允许摄像头权限后：移动手掌，鲸鱼会跟随

所有依赖（Three.js、MediaPipe 的 wasm / 模型 / 图文件）都已打包在本目录内，**完全离线可用**，不依赖任何 CDN 或本地服务器。

> 推荐 Chrome / Edge。首次打开需在浏览器弹出的提示中允许摄像头权限。
> 若摄像头无画面，请先检查摄像头上的物理隐私滑块（HP 部分机型有遮挡片）。

## 为什么能双击直接开

普通做法用 ES module + CDN，在 `file://` 协议下会被 CORS 拦截（`origin 'null'`）。本项目做了两处适配：

1. Three.js 从 ESM 换成 **r128 的 UMD 版本**，各 addon（OrbitControls / EffectComposer / UnrealBloomPass 等）以普通 `<script>` 标签加载，挂在全局 `THREE` 下，`script.js` 相应改为读取全局对象。
2. MediaPipe 的 wasm / `.data` / `.binarypb` / `.tflite` 等二进制资源全部 **base64 内联为 data URI**（见 `vendor/hands/hands-assets.js`），由 `locateFile()` 返回。Chrome 允许 `data:` 协议的 `fetch` / XHR / script 加载，因此绕开了 CORS。

核心动画逻辑（粒子生成、弹簧-阻尼跟随、转头限幅、尾部摆动、辉光后期）与原版完全一致，未作改动。

## 技术栈

- Three.js 0.128（UMD）：WebGL 渲染、粒子系统、后期处理 UnrealBloomPass
- MediaPipe Hands 0.4.1675469240：手部关键点识别（食指指尖）
- 纯前端，无构建步骤，无服务端

## 项目结构

```
index.html                  入口页（本地脚本 + 内联资源）
script.js                   主程序：场景 / 粒子 / 动画 / 手势跟随（已适配全局 THREE）
vendor/three/               Three.js UMD 及 addons（本地）
vendor/hands/hands.js       MediaPipe Hands 主脚本（本地）
vendor/hands/hands-assets.js  wasm/模型/图文件 的 data URI 映射
```

## 交互与参数

- 跟随/转向参数：`script.js` 顶部 `followCfg`（`kp`/`kd` 弹簧阻尼、`maxSpeed`/`maxAccel` 限速限加速、`deadband` 死区、`yawRate`/`pitchRate` 转头角速度）
- 辉光参数：`UnrealBloomPass` 的 `threshold` / `strength` / `radius`
- 摄像头预览样式：`index.html` 中 `#webcam` 的滤镜与镜像

## 可调节项

- 手势复杂度：`script.js` 中 `hands.setOptions` 的 `modelComplexity`（1=full 更准更慢，0=lite 更快）
- 性能：粒子数 `particleCount`（默认 120000），低配机器可下调

## 隐私

摄像头画面仅在本地浏览器中用于手势识别，不上传、不存储。可随时关闭摄像头权限。

---

适配说明：本项目为 `file://` 双击直开场景改造，依赖版本较原稿调整为 Three.js 0.128 UMD 以保证无构建、离线运行。动画逻辑与原稿一致。

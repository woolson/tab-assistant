# 搜索框玻璃渲染

`createSearchGlass` 提供经典、毛玻璃和液态玻璃三种材质。毛玻璃使用透明底色和 `backdrop-filter: blur()`。液态玻璃用一张统一着色的透镜处理背景，上下边缘单独绘制细高光。

- 材质参考 Glissé 的 Select 外壳。整张面板先轻微模糊背景，再按 Snell 折射定律计算弯曲边沿的位移。SVG 的红、绿、蓝通道共享一张位移图，以稍不同的强度模拟色散，最后调节亮度和饱和度。高光根据外沿的法线方向计算，主要落在上下边缘。[Glissé Select 源码](https://github.com/0kzh/glisse/blob/9db9c322e8f86c684d6e07612e1bccebd94e1de0/src/select.tsx)
- `contour.ts` 按 CSS 轮廓计算边沿距离和方向。`squircle` 对应四次超椭圆，其他浏览器版本沿用圆角。`liquidSurface.ts` 用 SVG 折射浏览器绘制的实时背景，生成的贴图只存放位移和高光透明度。
- 网页内搜索在顶层 dialog 中创建光学层，扩展 iframe 负责文字内容。整页蒙层通过 dialog 的大范围外阴影实现，在玻璃下面留出与 `squircle` 一致的孔洞，避免把玻璃染灰。
- 不要对光学层祖先设置 `opacity < 1`、`filter`、`backdrop-filter`、`mask` 或 `isolation`。退出时分别淡出各层，缩放只作用于 iframe。
- SVG 定义和光学层放在同一棵 DOM 树中，网页浮层使用自己的闭合 ShadowRoot。关闭时删除定义、取消计时器并断开 ResizeObserver。贴图解码完成后也会核对实例是否仍有效。
- 位移贴图长边最多 520px，高光蒙版按像素密度生成并限制总面积。最多缓存四组贴图。拖动时立即更新滤镜边界，停止后重新生成贴图。首次注入与重建升级通过 Webpack 构建哈希区分，重复快捷键保留同一渲染器的滤镜序号。
- 独立窗口和设置预览复用同一个渲染器。独立窗口使用内置背景。SVG 滤镜不可用时，CSS 底色、细边和轻度模糊仍能渲染。

`vendor/` 保留源码来源和许可证。从 Nordify 的 `maps.ts` 复用 PNG 编码及灰度、透明度通道打包。Glissé、Nordify 和 Shu Ding 的 MIT 许可证随构建产物一同分发。[Glissé](https://github.com/0kzh/glisse) · [Nordify css-liquid-glass](https://github.com/nordify/css-liquid-glass) · [Shu Ding 液态玻璃实验](https://github.com/shuding/liquid-glass)

实现参考 [CSS 与 SVG 液态玻璃实验](https://kube.io/blog/liquid-glass-css-svg/)、[Apple Liquid Glass 设计介绍](https://developer.apple.com/videos/play/wwdc2025/219/) 及 [CSS corner-shape](https://drafts.csswg.org/css-borders-4/#propdef-corner-shape)。

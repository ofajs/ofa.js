# 网站内容修改流程

本目录下的官网采用「源文件 → 多语言 → 构建产物」的流程。修改网站内容时，请严格按下面的顺序操作，不要直接改 `docs/website/` 中生成好的页面。

## 1. 先改简体中文源文件

所有内容的源头是：

```text
docs/origin/cn/
```

页面、导航、页脚、博客、教程、API 文档等，先在这里修改。

## 样式与共享界面

如果修改的是**样式、布局、共享组件、脚本或静态资源**，不要改 `docs/origin/`，也不要在 `docs/website/` 的语言目录（`cn/`、`t-cn/`、`en/`、`ja/`、`es/`）里改。请改 `docs/website/` 下与语言无关的目录和文件：

```text
docs/website/templates/     # 页面外壳、根语言页模板
docs/website/components/    # 共享组件（导航、搜索、playground、AI demo 等）
docs/website/styles/        # 全站样式、loading、博客样式等
docs/website/content/       # 页面运行时代码、示例数据、搜索索引内容
docs/website/assets/        # 图片、字体等静态资源
docs/website/app.mjs        # 应用入口与路由进度等
docs/website/boot.js        # 启动引导
docs/website/analytics.js   # 统计脚本
```

对应的语言生成目录：

```text
docs/website/cn/
docs/website/t-cn/
docs/website/en/
docs/website/ja/
docs/website/es/
```

全部是构建产物，不要直接编辑；`docs/website/index.html` 也是由 `templates/root-index.html` 生成的，不属于源文件。

## 2. 同步到其他语言

其他语言位于：

```text
docs/origin/t-cn/   # 繁體中文（由 OpenCC 自动生成）
docs/origin/en/     # English
docs/origin/ja/     # 日本語
docs/origin/es/     # Español
```

- `docs/origin/t-cn/` 不手工修改，由 `npm run sync:t-cn` 从 `docs/origin/cn/` 自动转换；
- `docs/origin/en/`、`docs/origin/ja/`、`docs/origin/es/` 需要同步对应的翻译文案；
- 日文和西班牙语可以基于英文版本进行 AI 翻译，但必须保持代码、指令、组件名和占位符不变。

## 3. 构建到 docs/website

完成 `docs/origin/` 下的修改后，执行：

```bash
npm run build:website
```

命令会：

1. 自动把 `docs/origin/cn/` 转换为 `docs/origin/t-cn/`；
2. 读取所有语言源文件；
3. 生成每页的 SCSR 完整 HTML；
4. 输出到：

```text
docs/website/cn/
docs/website/t-cn/
docs/website/en/
docs/website/ja/
docs/website/es/
```

最终部署和预览使用的是 `docs/website/`，但它是构建产物，不要作为源文件直接编辑。

## 快速检查

```bash
npm run build:website
npm test
```

构建后确认各语言页面数量一致，并检查 `docs/website/` 中目标页面是否已生成。

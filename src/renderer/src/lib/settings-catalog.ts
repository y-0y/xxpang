import type { SettingsSearchEntry } from './settings-search'

type Section = 'appearance' | 'background' | 'typography' | 'editor' | 'files' | 'shortcuts' | 'plugins' | 'advanced'

/** Destinations use semantic section ids and stable pref-* anchors, never localized DOM text. */
export const SETTINGS_CATALOG = [
  { section: 'appearance', anchor: 'mode', label: '明暗模式', aliases: ['浅色', '深色', '跟随系统', '夜间', 'dark mode'] },
  { section: 'appearance', anchor: 'theme', label: '配色主题', aliases: ['鼠尾草', '石板', '素笺', '樱花奶霜', '制图', '柔白', 'Sage', 'Slate', 'Wasp', 'Retroma', 'theme'] },
  { section: 'appearance', anchor: 'accent', label: '强调色', aliases: ['主色', '按钮颜色', '链接颜色', '鼠尾草', '雾蓝', '岩紫', '陶粉', '麦褐', '石墨', '柔白', 'accent'] },
  { section: 'appearance', anchor: 'scale', label: '界面缩放', aliases: ['界面变大', '窗口缩放', 'DPI', '125%', 'UI scale'] },
  { section: 'appearance', anchor: 'tree', label: '文件夹图标', aliases: ['侧边栏图标', '换个图标', '自定义图标', 'folder icon'] },
  { section: 'background', anchor: 'wallpaper', label: '背景图片', aliases: ['壁纸', '填充方式', '图片库', '图片可见度', '图片模糊', 'wallpaper'] },
  { section: 'background', anchor: 'glass', label: '玻璃与磨砂', aliases: ['透明度', '不透明度', '磨砂强度', '正文区', 'frosted glass'] },
  { section: 'typography', anchor: 'fonts', label: '中文、英文与代码字体', aliases: ['字体', '字体预览', '等宽', '中文字体', '英文字体', '代码字体', 'font family'] },
  { section: 'typography', anchor: 'spacing', label: '字号、行高与正文宽度', aliases: ['字体大小', '文本宽度', '段落排版', '全宽', '左对齐', 'font size', 'line height'] },
  { section: 'typography', anchor: 'tables', label: '表格样式', aliases: ['表头', '卡片表格', '网格', '简约', '斑马纹', '横线', 'Markdown 表格', 'table style'] },
  { section: 'typography', anchor: 'code', label: '代码块样式', aliases: ['代码', '纸张', '终端', '简约', '方格', 'code block'] },
  { section: 'editor', anchor: 'opening', label: '打开文件时的默认模式', aliases: ['阅读模式', '编辑模式', '源码模式', 'default mode'] },
  { section: 'editor', anchor: 'opening', label: '重新打开时续读', aliases: ['上次位置', '阅读位置', '阅读进度', '恢复滚动', 'resume reading'] },
  { section: 'editor', anchor: 'writing', label: '纯所见即所得', aliases: ['隐藏 Markdown 标记', '纯编辑', 'WYSIWYG'] },
  { section: 'files', anchor: 'saving', label: '自动保存与延迟', aliases: ['保存频率', '自动保存延迟', 'autosave'] },
  { section: 'files', anchor: 'recovery', label: '本地草稿恢复', aliases: ['未保存', '备份', '崩溃', 'draft recovery'] },
  { section: 'files', anchor: 'folders', label: '拖入文件时复制到工作区', aliases: ['拖拽', '文件导入', '拖放', 'drop files'] },
  { section: 'files', anchor: 'folders', label: '备忘录位置', aliases: ['备忘录目录', '手记存放', 'notes folder'] },
  { section: 'shortcuts', anchor: 'global-keys', label: '全局快捷键', aliases: ['显示或隐藏窗口', '组合键', '快捷键冲突', 'global shortcuts'] },
  { section: 'shortcuts', anchor: 'markup-keys', label: '高亮与下划线快捷键', aliases: ['标记', '标注', 'highlight', 'underline'] },
  { section: 'plugins', anchor: 'plugins', label: '启用或禁用插件', aliases: ['内置插件', '扩展', '插件开关', 'plugins'] },
  { section: 'plugins', anchor: 'plugin-webview', label: '网页视图与搜索引擎', aliases: ['网页链接', '浏览器', '百度', 'Google', 'web viewer'] },
  { section: 'plugins', anchor: 'plugin-pdf', label: 'PDF 阅读器', aliases: ['PDF 阅读位置', 'PDF 摘录', 'PDF reader'] },
  { section: 'plugins', anchor: 'plugin-html', label: 'HTML 查看器', aliases: ['本地报告', '网页预览', 'HTML viewer'] },
  { section: 'plugins', anchor: 'plugin-data', label: '数据查看器', aliases: ['CSV', 'TSV', 'JSON', 'data viewer'] },
  { section: 'plugins', anchor: 'plugin-document-tasks', label: '本文待办', aliases: ['任务清单', '文档待办', 'checklist'] },
  { section: 'plugins', anchor: 'plugin-graph', label: '关系图谱', aliases: ['双向链接', '节点', 'graph'] },
  { section: 'plugins', anchor: 'plugin-reading-status', label: '阅读状态', aliases: ['未读', '已读', '正在读', 'reading status'] },
  { section: 'plugins', anchor: 'plugin-anchor', label: 'Markdown 锚点与注释清理', aliases: ['目录链接', '锚点清理', 'HTML 注释', 'anchor cleanup'] },
  { section: 'advanced', anchor: 'config', label: '配置文件与配置文件夹', aliases: ['设置路径', 'settings.yaml', '配置目录', '数据位置', 'config folder'] }
] as const satisfies readonly SettingsSearchEntry<Section>[]

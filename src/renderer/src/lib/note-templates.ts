// Everything here is local Markdown. The chooser and the document use the
// same section list, so the structure preview can never drift from the note.
export interface NoteTemplate {
  id: string
  name: string
  purpose: string
  aliases: string[]
  titlePrompt: string
  sections: readonly (readonly [heading: string, scaffold: string])[]
}

export const NOTE_TEMPLATES: readonly NoteTemplate[] = [
  {
    id: 'paper', name: '文献阅读', purpose: '把作者的结论和自己的判断分开记录。',
    aliases: ['论文', '文献笔记', 'paper', 'reading'], titlePrompt: '论文题目',
    sections: [
      ['文献信息', '- 作者与年份：\n- 发表来源 / DOI：'],
      ['研究问题', '这篇论文想回答的问题：'],
      ['方法与证据', '- 方法：\n- 支撑结论的图表或页码：'],
      ['结论与疑问', '- 作者的结论：\n- 我的疑问或可能的局限：'],
      ['下一步', '- [ ] ']
    ]
  },
  {
    id: 'experiment', name: '实验日志', purpose: '留下足够的条件，让下次的自己能复现实验。',
    aliases: ['实验记录', '复现', 'experiment', 'lab'], titlePrompt: '实验名称',
    sections: [
      ['目标与假设', '预期观察到的变化：'],
      ['环境与输入', '- 环境 / 版本：\n- 数据与参数：'],
      ['复现步骤', '1. '],
      ['结果与解释', '- 实际观察：\n- 与预期的差异：'],
      ['下一轮实验', '- [ ] ']
    ]
  },
  {
    id: 'meeting', name: '组会纪要', purpose: '留下决定、负责人和期限，不只记讨论经过。',
    aliases: ['会议记录', '会议纪要', 'meeting', 'minutes'], titlePrompt: '组会议题',
    sections: [
      ['会议信息', '- 参会人：\n- 本次要解决的问题：'],
      ['讨论要点', '- '],
      ['决定与依据', '- 决定：\n- 依据：'],
      ['行动项', '- [ ] 事项（负责人：；期限：）'],
      ['待确认问题', '- ']
    ]
  }
]

export function buildTemplateNote(template: NoteTemplate, now = new Date()) {
  // Calendar dates must follow the writer, not UTC (especially after midnight).
  const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
  const text = ['# ' + template.titlePrompt, '记录日期：' + day,
    ...template.sections.map(([heading, scaffold]) => '## ' + heading + '\n\n' + scaffold)
  ].join('\n\n') + '\n'
  return { title: template.name + '-' + day, text, selection: { anchor: 2, head: 2 + template.titlePrompt.length } }
}

import type { GeneratedPBLContent, SceneOutline } from '../types/generation'

// The outline already contains the learning objectives. Keep a structured checklist
// beside the project brief so the learner can revisit each one.
export function project(outline: SceneOutline): GeneratedPBLContent | null {
  const config = outline.pblConfig
  if (!config) return null
  const skills = Array.isArray(config.targetSkills) ? config.targetSkills : []
  const items = [
    ...new Set([...skills, ...outline.keyPoints].filter((x) => typeof x === 'string' && x.trim())),
  ]
  return {
    projectConfig: {
      projectInfo: {
        title: config.projectTopic || outline.title,
        description: config.projectDescription || outline.description,
      },
      issueboard: {
        issues: items.map((title, index) => ({ id: outline.id + '-' + index, title, description: '' })),
      },
    },
  }
}

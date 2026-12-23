/** Shape shared by saved project lessons and the reading view. */
export interface PBLProjectConfig {
  projectInfo: { title: string; description: string }
  issueboard: { issues: Array<{ id: string; title: string; description: string }> }
}

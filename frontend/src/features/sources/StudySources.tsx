'use client'
import { Picker } from '@/design/Picker'
import { Segments, Notice, Loading } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { artifacts, scopeSets } from '@/lib/http/courses'
import { useResource } from '@/hooks/useResource'
import FilePicker from './FilePicker'
import { customGroups, selectedFiles } from './selection'
import './sources.css'

type Choice = number[] | null
export function StudySources({
  courseId,
  kind,
  value,
  set,
}: {
  courseId: string
  kind: 'quiz' | 'flashcards'
  value: Choice
  set: (ids: Choice) => void
}) {
  const zh = useLang().lang === 'zh'
  const key = value === null ? null : courseId
  const files = useResource(key, () => artifacts.list(courseId))
  const groups = useResource(key, () => scopeSets.list(courseId))
  const list = customGroups(groups.data || [])
  const automatic =
    kind === 'quiz'
      ? zh
        ? '优先参考历年真题。'
        : 'Past papers are prioritized.'
      : zh
        ? '优先参考讲义，其次是辅导资料。'
        : 'Prioritizes lectures, then tutorials.'
  return (
    <div className="source-choice">
      <Segments
        label={zh ? '资料范围' : 'Sources'}
        value={value === null ? 'auto' : 'pick'}
        options={[
          ['auto', zh ? '自动选择' : 'Automatic'],
          ['pick', zh ? '指定资料' : 'Select files'],
        ]}
        onChange={(choice) => set(choice === 'auto' ? null : (value ?? []))}
      />
      {value === null ? (
        <p className="fine">{automatic}</p>
      ) : (
        <>
          {files.error ? (
            <Notice>
              {files.error}{' '}
              <button type="button" className="action-link" onClick={files.refresh}>
                {zh ? '重试' : 'Retry'}
              </button>
            </Notice>
          ) : files.loading ? (
            <Loading />
          ) : (
            <>
              {list.length > 0 && (
                <Picker<number>
                  label={zh ? '从分组选择' : 'Choose a group'}
                  value={-1}
                  placeholder={zh ? '从分组选择…' : 'Choose a group…'}
                  onChange={(id) => {
                    const group = list.find((row) => row.id === id)
                    if (group) set(selectedFiles(group.artifact_ids, files.data || []))
                  }}
                  options={list.map((g) => {
                    const count = selectedFiles(g.artifact_ids, files.data || []).length
                    return {
                      value: g.id,
                      label: g.name,
                      meta: zh ? count + ' 份可用' : count + ' available',
                      disabled: !count,
                    }
                  })}
                />
              )}
              <FilePicker files={files.data || []} selected={value} onChange={set} />
              {!!files.data?.length && (
                <p className="fine">
                  {zh
                    ? '仅选用已通过审核、可打开的文件。'
                    : 'Only approved files you can access are available.'}
                </p>
              )}
            </>
          )}
          {groups.error && (
            <Notice tone="warning">
              {zh
                ? '分组暂不可用，仍可手动选文件。'
                : 'Groups unavailable. You can still choose individual files.'}{' '}
              <button type="button" className="action-link" onClick={groups.refresh}>
                {zh ? '重试' : 'Retry'}
              </button>
            </Notice>
          )}
        </>
      )}
    </div>
  )
}

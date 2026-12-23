'use client'
import { useState } from 'react'
import { useLang } from '@/lib/i18n'
import { availableFiles } from './selection'
import type { Artifact } from '@/lib/types'
import { categoryName, filterFiles } from '@/features/resources/files'
import './sources.css'

export default function FilePicker({
  files,
  selected,
  onChange,
  disabled,
}: {
  files: Artifact[]
  selected: number[]
  onChange: (ids: number[]) => void
  disabled?: boolean
}) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const [query, search] = useState('')
  const list = availableFiles(files)
  const visible = filterFiles(list, 'all', query)
  const chosen = new Set(selected)
  const all = visible.length > 0 && visible.every((row) => chosen.has(row.id))
  function toggle(rows: Artifact[], enabled: boolean) {
    const ids = new Set(selected)
    for (const row of rows)
      if (enabled) ids.add(row.id)
      else ids.delete(row.id)
    onChange(Array.from(ids))
  }
  const selection = zh
    ? '已选 ' + selected.length + ' / ' + list.length + ' 份'
    : selected.length + ' of ' + list.length + ' selected'
  if (!list.length)
    return (
      <p className="fine">
        {zh ? '暂无可选文件。可在课程资料中上传或解锁。' : 'Upload or unlock a course file to use it here.'}
      </p>
    )
  return (
    <fieldset disabled={disabled} className="source-list">
      <legend className="sr-only">{zh ? '可用资料' : 'Available files'}</legend>
      {list.length > 5 && (
        <input
          className="control"
          type="search"
          placeholder={zh ? '搜索文件' : 'Find files'}
          aria-label={zh ? '搜索可用资料' : 'Search available files'}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <div className="spread">
        <span className="fine" aria-live="polite">
          {selection}
        </span>
        {!!visible.length && (
          <button type="button" className="action-link" onClick={() => toggle(visible, !all)}>
            {all ? (zh ? '取消全选' : 'Deselect all') : zh ? '全选' : 'Select all'}
            {query.trim() ? (zh ? '匹配项' : ' matches') : ''}
          </button>
        )}
      </div>
      <div className="source-scroll">
        {visible.map((f) => (
          <label className="source-row" key={f.id}>
            <input
              type="checkbox"
              checked={chosen.has(f.id)}
              onChange={(e) => toggle([f], e.target.checked)}
            />
            <span>
              <b>{f.file_name}</b>
              <small>
                {categoryName(f.doc_type, lang)}
                {f.week != null ? (zh ? ' · 第 ' + f.week + ' 周' : ' · Week ' + f.week) : ''}
              </small>
            </span>
          </label>
        ))}
        {!visible.length && <p className="fine">{zh ? '没有匹配文件' : 'No matching files'}</p>}
      </div>
    </fieldset>
  )
}

'use client'
import { useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { ArrowRight, BookOpen, ExternalLink } from 'lucide-react'
import { Dialog, Loading } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { courseUrl } from '@/lib/navigation'
import '@/features/resources/reader.css'

const PdfReader = dynamic(() => import('@/features/resources/PdfReader').then((m) => m.PdfReader), {
  loading: () => <Loading />,
})

export function SampleReader({ courseId, page }: { courseId: string; page?: number }) {
  const zh = useLang().lang === 'zh'
  const [open, setOpen] = useState(false)
  const title = 'The Sobel operator · Sobel 算子'
  const url = '/sobel-lab.pdf'
  return (
    <>
      <button type="button" className={page ? 'action-link' : 'btn primary'} onClick={() => setOpen(true)}>
        <BookOpen size={17} />
        {page
          ? zh
            ? '回看讲义第 ' + page + ' 页'
            : 'Review lab page ' + page
          : zh
            ? '阅读示例讲义'
            : 'Read sample PDF'}
      </button>
      {open && (
        <Dialog title={title} width={960} className="pdf-dialog" onClose={() => setOpen(false)}>
          <PdfReader
            material={{ course_id: courseId, id: -1, file_name: title }}
            url={new URL(url, window.location.origin).href}
            initialPage={page}
          />
          <div className="file-tools">
            <a
              href={url + (page ? '#page=' + page : '')}
              target="_blank"
              rel="noopener noreferrer"
              className="action-link"
            >
              {zh ? '打开原文件' : 'Open PDF'} <ExternalLink size={15} />
            </a>
            {page ? (
              <button type="button" className="btn primary small" onClick={() => setOpen(false)}>
                {zh ? '返回练习' : 'Back to practice'}
              </button>
            ) : (
              <Link href={courseUrl(courseId)} className="btn primary small" prefetch={false}>
                {zh ? '开始练闪卡' : 'Study flashcards'} <ArrowRight size={16} />
              </Link>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}

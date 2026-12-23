import Link from 'next/link'
import { Blank } from '@/design/ui'
export default function NotFound() {
  return (
    <main className="page narrow">
      <Blank title="找不到这个页面" detail="404 · Page not found">
        <Link className="btn primary" href="/">
          返回首页
        </Link>
      </Blank>
    </main>
  )
}

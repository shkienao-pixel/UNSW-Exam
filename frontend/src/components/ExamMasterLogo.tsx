import Image from 'next/image'

export default function ExamMasterLogo({
  height = 34,
  compact = false,
}: {
  height?: number
  compact?: boolean
}) {
  return (
    <span className="brand" aria-label="Exam Master">
      <i className="brand-mark" aria-hidden>
        <Image src="/mark.svg" width={height} height={height} alt="" unoptimized />
      </i>
      {!compact && <span>Exam Master</span>}
    </span>
  )
}

import type { SVGProps } from 'react'

export function CycloneIcon({ strokeWidth = 2, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M12 9c0-4.5 3.5-6.5 8-6" />
      <path d="M12 15c0 4.5-3.5 6.5-8 6" />
    </svg>
  )
}

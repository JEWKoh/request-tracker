import { Badge, type BadgeTone } from '../../../shared/ui/Badge'
import type { Request } from '../api/schemas'

const labels: Record<Request['status'], { text: string; tone: BadgeTone }> = {
  open: { text: 'Open', tone: 'neutral' },
  in_progress: { text: 'In progress', tone: 'info' },
  done: { text: 'Done', tone: 'success' },
}

export function StatusBadge({ status }: { status: Request['status'] }) {
  return <Badge tone={labels[status].tone}>{labels[status].text}</Badge>
}

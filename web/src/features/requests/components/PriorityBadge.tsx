import { Badge, type BadgeTone } from '../../../shared/ui/Badge'
import type { Request } from '../api/schemas'

const labels: Record<Request['priority'], { text: string; tone: BadgeTone }> = {
  low: { text: 'Low', tone: 'neutral' },
  normal: { text: 'Normal', tone: 'info' },
  high: { text: 'High', tone: 'danger' },
}

export function PriorityBadge({ priority }: { priority: Request['priority'] }) {
  return <Badge tone={labels[priority].tone}>{labels[priority].text}</Badge>
}

import type { JobHandler } from '../types'
import { blogAutopublishJob } from '../../blog/service'
import { mediaWatchdogJob, processMediaJob, purgeMediaJob } from '../../media/service'
import { dmSendJob } from '../../autoreply/send'
import { billingDailyJob, renewalRemindersJob } from '../../billing-jobs'
import { inactivityJob, insightsDailyJob, insightsSyncJob } from '../../engagement-jobs'
import { webhookMetaJob } from '../../autoreply/webhook'
import { linkHealthJob, linkMilestonesJob } from '../../links/link-jobs'
import { unfurlLinkJob } from '../../links/unfurl-job'
import { avatarMirrorJob } from '../../social-account-avatar'
import { hashtagSignalsJob } from '../../hashtags/research'
import { dataDeletionJob } from '../../meta-callbacks'
import { newsRefreshJob } from '../../news/service'
import { telegramSendJob } from '../../telegram'
import { plannerRemindersJob, plannerWeeklyJob } from '../../planner/jobs'
import { publishPollJob, publishReconcileJob, publishTargetJob } from '../../publishing/pipeline'
import { purge } from './maintenance'
import { noop } from './system'
import { tokenRefresh, tokenRefreshOne } from './token'

/** Queue name → handler. Domain handlers join here milestone by milestone (docs/blueprint/15 §2). */
export const handlers: Record<string, JobHandler> = {
  'system.noop': noop,
  'maintenance.purge': purge,
  'meta.data_deletion': dataDeletionJob,
  'token.refresh': tokenRefresh,
  'token.refresh.one': tokenRefreshOne,
  'media.process': processMediaJob,
  'media.watchdog': mediaWatchdogJob,
  'media.purge': purgeMediaJob,
  'publish.target': publishTargetJob,
  'publish.poll': publishPollJob,
  'publish.reconcile': publishReconcileJob,
  'links.unfurl': unfurlLinkJob,
  'accounts.avatar': avatarMirrorJob,
  'links.milestones': linkMilestonesJob,
  'links.health': linkHealthJob,
  'telegram.send': telegramSendJob,
  'webhook.meta': webhookMetaJob,
  'dm.send': dmSendJob,
  'billing.daily': billingDailyJob,
  'billing.renewal-reminders': renewalRemindersJob,
  'insights.daily': insightsDailyJob,
  'insights.sync': insightsSyncJob,
  'engagement.inactivity': inactivityJob,
  'hashtags.signals': hashtagSignalsJob,
  'planner.weekly': plannerWeeklyJob,
  'planner.reminders': plannerRemindersJob,
  'news.refresh': newsRefreshJob,
  'blog.autopublish': blogAutopublishJob
}

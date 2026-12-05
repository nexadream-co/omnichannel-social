import { contactSchema, submitContact } from '../core/public-site'
import { CAPTCHA_HEADER, requireCaptcha } from '../core/services/captcha'

export default defineEventHandler(async (event) => {
  const ctx = requestContext(event)
  await requireCaptcha(getRequestHeader(event, CAPTCHA_HEADER), ctx.ip)
  return submitContact(ctx, await readValidatedJson(event, contactSchema))
})

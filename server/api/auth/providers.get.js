import { defineEventHandler, setHeader } from 'h3'
import { oauthProviderAvailability } from '../../utils/oauth/config'

// Какие способы входа настроены на сервере: клиент по этим флагам показывает
// или скрывает кнопки VK ID и Яндекс ID. Секреты и client_id наружу не отдаём
export default defineEventHandler((event) => {
  setHeader(event, 'Cache-Control', 'no-store')

  return { providers: oauthProviderAvailability() }
})

const { webTopics } = require('./bank-questions')

function publicWebLink(value) {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href
  } catch {
    return undefined
  }
}

async function searchBankWeb(bankName, { state, startDate, endDate }, topic) {
  if (topic === 'none') return []
  const name = bankName.replace(/,\s*(?:national association|n\.?a\.?)$/i, '')
    .replace(/[^\p{L}\p{N} &'-]/gu, ' ').trim().slice(0, 120)
  if (!name) return []
  const topicText = webTopics[topic]
  const key = process.env.BRAVE_SEARCH_API_KEY?.trim()
  const url = key
    ? new URL('https://api.search.brave.com/res/v1/web/search')
    : new URL('https://en.wikipedia.org/w/rest.php/v1/search/page')
  const headers = { Accept: 'application/json' }

  if (key) {
    const location = topic === 'branch_changes' ? ' ' + state + ' ' + startDate.slice(0, 4) + ' ' + endDate.slice(0, 4) : ''
    url.search = new URLSearchParams({
      q: '"' + name + '" ' + topicText + location,
      count: '3',
      safesearch: 'strict',
      text_decorations: 'false',
    })
    headers['X-Subscription-Token'] = key
  } else {
    url.search = new URLSearchParams({ q: '"' + name + '" ' + topicText, limit: '3' })
    headers['User-Agent'] = 'BankTrace/1.0 (https://github.com/Kchen2461/BankTrace)'
  }

  const response = await fetch(url, { headers, signal: AbortSignal.timeout(5000), redirect: 'error' })
  if (!response.ok) throw new Error('Public web search returned HTTP ' + response.status)
  const results = await response.json()
  const pages = key ? results.web?.results : results.pages
  return (pages ?? []).slice(0, 3).flatMap((page, index) => {
    const link = key ? publicWebLink(page.url) : 'https://en.wikipedia.org/wiki/' + encodeURIComponent(page.key)
    const excerpt = String(key ? page.description ?? '' : page.excerpt ?? page.description ?? '')
      .replace(/<\/?[^>]+>/g, '').trim().slice(0, 650)
    if (!link || !excerpt || (!key && !page.key)) return []
    const title = String(page.title ?? 'Public web result').trim().slice(0, 150)
    return [{
      id: 'web-' + (index + 1),
      label: key ? title : 'Wikipedia · ' + title,
      url: link,
      data: { title, excerpt, sourceType: key ? 'public web search result' : 'Wikipedia search result' },
    }]
  })
}

module.exports = { searchBankWeb }

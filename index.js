const express = require('express')
const app = express()
const wellsFargoCertificate = 3511
const institutionFields = 'NAME,CERT,ESTYMD,ENDEFYMD,ACTIVE'
const bankNameLookupLimit = 10
const { answerBankQuestion, limitQuestions, questionError } = require('./bank-questions')

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

async function queryFdic(endpoint, filters, fields, limit = 1) {
  const url = new URL('https://api.fdic.gov/banks/' + endpoint)
  url.search = new URLSearchParams({
    filters: filters.join(' AND '),
    fields,
    limit: String(limit),
    format: 'json',
  })

  const response = await fetch(url, { signal: AbortSignal.timeout(12000) })
  if (!response.ok) {
    const error = new Error('FDIC returned HTTP ' + response.status)
    error.status = response.status
    error.retryAfter = response.headers.get('retry-after')
    throw error
  }
  return { ...await response.json(), sourceUrl: url.href }
}

async function findFdicEvidence(endpoint, filters, fields) {
  const result = await queryFdic(endpoint, filters, fields)
  return {
    record: result.data[0]?.data,
    snapshotDate: result.meta?.index?.createTimestamp?.slice(0, 10),
    sourceUrl: result.sourceUrl,
  }
}

function normalizeBankName(name) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

async function resolveBank(bankName) {
  const name = normalizeBankName(bankName)
  const wellsFargoNames = ['wells fargo', 'wells fargo bank', 'wells fargo bank, national association']
  if (!name || wellsFargoNames.includes(name)) {
    return { certificate: wellsFargoCertificate }
  }

  const namePattern = name.split(' ')
    .map((word) => word.replace(/[+\-=&|!(){}\[\]^"~*?:\\/<>]/g, '\\$&'))
    .join('\\ ')
  const result = await queryFdic('institutions', ['NAME:' + namePattern + '*'], institutionFields, bankNameLookupLimit)
  const candidates = result.data.map(({ data }) => data)
  if (candidates.length === 0) {
    return { error: 'No FDIC institution matched that bank name. Try its official name.' }
  }
  const exactMatches = candidates.filter((bank) => normalizeBankName(bank.NAME) === name)
  const matches = exactMatches.length ? exactMatches : candidates
  if (result.meta.total > candidates.length || matches.length !== 1) {
    return { error: 'Multiple FDIC institutions matched that name. Enter a more specific bank name.' }
  }
  return { certificate: matches[0].CERT, bank: matches[0] }
}

async function findBankActivity(certificate, state, startDate, endDate) {
  const certificateFilter = 'CERT:' + certificate
  const firstYear = Number(startDate.slice(0, 4)) + Number(startDate.slice(5) > '06-30')
  const lastYear = Number(endDate.slice(0, 4)) - Number(endDate.slice(5) < '06-30')
  if (firstYear <= lastYear) {
    const { record, sourceUrl } = await findFdicEvidence('sod', [
      certificateFilter, 'STALPBR:' + state, 'YEAR:[' + firstYear + ' TO ' + lastYear + ']',
    ], 'YEAR,NAMEFULL,NAMEBR,ADDRESBR,CITYBR,ZIPBR')
    if (record) {
      return {
        NAME: record.NAMEFULL,
        OFFICE: record.NAMEBR,
        ADDRESS: record.ADDRESBR,
        CITY: record.CITYBR,
        ZIP: record.ZIPBR,
        date: record.YEAR + '-06-30',
        evidence: 'FDIC Summary of Deposits',
        sourceUrl,
      }
    }
  }

  const { record: event, sourceUrl: historyUrl } = await findFdicEvidence('history', [
    certificateFilter,
    'OFF_PSTALP:' + state,
    'EFFDATE:[' + startDate + ' TO ' + endDate + ']',
    'CHANGECODE:(711 OR 721)',
  ], 'INSTNAME,OFF_NAME,OFF_PADDR,OFF_PCITY,OFF_PZIP5,EFFDATE,CHANGECODE_DESC')
  if (event) {
    return {
      NAME: event.INSTNAME,
      OFFICE: event.OFF_NAME,
      ADDRESS: event.OFF_PADDR,
      CITY: event.OFF_PCITY,
      ZIP: event.OFF_PZIP5,
      date: event.EFFDATE.slice(0, 10),
      evidence: event.CHANGECODE_DESC,
      sourceUrl: historyUrl,
    }
  }

  const { record: office, snapshotDate, sourceUrl: locationsUrl } = await findFdicEvidence('locations', [
    certificateFilter, 'STALP:' + state,
  ], 'NAME,OFFNAME,ADDRESS,CITY,ZIP')
  if (office && startDate <= snapshotDate && snapshotDate <= endDate) {
    return {
      NAME: office.NAME,
      OFFICE: office.OFFNAME,
      ADDRESS: office.ADDRESS,
      CITY: office.CITY,
      ZIP: office.ZIP,
      date: snapshotDate,
      evidence: 'FDIC active office listing',
      sourceUrl: locationsUrl,
    }
  }

  return null
}

function filterError({ bankName = '', state, startDate, endDate }) {
  if (typeof bankName !== 'string' || bankName.length > 150) {
    return 'Enter a bank name of up to 150 characters.'
  }
  if (typeof state !== 'string' || !/^[A-Z]{2}$/.test(state)) {
    return 'Select a state.'
  }
  if (!isValidDate(startDate) || !isValidDate(endDate) || startDate < '2010-01-01' || endDate < startDate) {
    return 'Choose a valid date range starting on or after January 1, 2010.'
  }
}

async function searchBank({ bankName = '', state, startDate, endDate }) {
  const match = await resolveBank(bankName)
  if (match.error) return match

  const activity = await findBankActivity(match.certificate, state, startDate, endDate)
  if (!activity) return { institutions: [], total: 0 }

  const bank = match.bank ?? (await findFdicEvidence(
    'institutions', ['CERT:' + match.certificate], institutionFields,
  )).record
  if (!bank) throw new Error('FDIC did not return the matched institution record')

  return { institutions: [{ ...bank, activity: { ...activity, state } }], total: 1 }
}

async function branchOpeningYears({ bankName = '', state, startDate, endDate }) {
  const match = await resolveBank(bankName)
  if (match.error) return match

  const result = await queryFdic('history', [
    'CERT:' + match.certificate,
    'OFF_PSTALP:' + state,
    'EFFDATE:[' + startDate + ' TO ' + endDate + ']',
    'CHANGECODE:711',
  ], 'EFFDATE', 1000)
  const years = [...new Set(result.data.map(({ data }) => data.EFFDATE.slice(0, 4)))].sort()
  const scope = state + ' from ' + startDate + ' through ' + endDate
  const bank = match.bank?.NAME ?? 'Wells Fargo'
  const answer = result.meta.total > result.data.length
    ? 'The FDIC returned a partial result for ' + scope + '. Years in the returned records: ' + years.join(', ') + '.'
    : years.length
      ? 'FDIC records show ' + bank + ' branch openings in ' + scope + ' in these years: ' + years.join(', ') + '.'
      : 'The FDIC returned no branch-opening records for ' + bank + ' in ' + scope + '.'
  return { answer, sources: [{ id: 'openings', label: 'FDIC BankFind · Branch opening records', url: result.sourceUrl }] }
}

app.get('/api/institutions', async (req, res) => {
  const error = filterError(req.query)
  if (error) return res.status(400).json({ error })
  try {
    const result = await searchBank(req.query)
    if (result.error) return res.status(422).json({ error: result.error })
    res.json(result)
  } catch (error) {
    if (error.status === 429) {
      if (error.retryAfter) res.set('Retry-After', error.retryAfter)
      return res.status(429).json({ error: 'The FDIC is limiting requests. Wait before searching again.' })
    }
    console.error('FDIC activity request failed:', error.message)
    res.status(502).json({ error: 'Could not load FDIC records. Please try again.' })
  }
})

app.post('/api/ask', limitQuestions, express.json({ limit: '4kb' }), async (req, res) => {
  const { question, filters } = req.body ?? {}
  const error = questionError(question) || filterError(filters ?? {})
  if (error) return res.status(400).json({ error })

  try {
    const openingQuestion = normalizeBankName(question).match(
      /^in which years (?:have|were) (?:(.+?) )?branches (?:been )?(?:established|opened)\??$/,
    )
    if (openingQuestion) {
      const requestedBank = openingQuestion[1]
      const selectedBank = normalizeBankName(filters.bankName || 'Wells Fargo')
      if (requestedBank && requestedBank !== selectedBank) {
        return res.status(422).json({ error: 'Select the bank named in the question before asking about its opening years.' })
      }
      const result = await branchOpeningYears(filters)
      if (result.error) return res.status(422).json({ error: result.error })
      return res.json(result)
    }
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: 'The AI panel needs a Gemini API key configured on the server.' })
    }

    const result = await searchBank(filters)
    if (result.error) return res.status(422).json({ error: result.error })
    const bank = result.institutions[0]
    if (!bank) return res.json({ answer: 'I found no FDIC evidence for the selected bank, state, and dates.', sources: [] })

    res.json(await answerBankQuestion(question.trim(), filters, bank))
  } catch (error) {
    if (error.status === 429) {
      if (error.retryAfter) res.set('Retry-After', error.retryAfter)
      return res.status(429).json({ error: 'A data provider is limiting requests. Wait before trying again.' })
    }
    console.error('Bank question failed:', error.message)
    if (error.provider === 'Gemini' && error.status === 400) {
      return res.status(502).json({ error: 'Gemini rejected the request. Check the Express console for the error code.' })
    }
    res.status(502).json({ error: 'Could not answer the question right now. Please try again.' })
  }
}, (error, req, res, next) => {
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large.' })
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Send a valid JSON request.' })
  next(error)
})

const port = Number(process.env.PORT || 3000)
const server = app.listen(port, () => console.log('BankTrace API listening on port ' + server.address().port))

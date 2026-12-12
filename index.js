const express = require('express')
const app = express()
const wellsFargoCertificate = 3511
const institutionFields = 'NAME,CERT,ESTYMD,ENDEFYMD,ACTIVE'
const bankNameLookupLimit = 10
const { answerBankQuestion, limitQuestions, planBankQuestion, questionError, scopeMessage } = require('./bank-questions')
const { searchBankWeb } = require('./bank-web-sources')

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

async function queryFdic(endpoint, filters, fields, limit = 1, offset = 0) {
  const url = new URL('https://api.fdic.gov/banks/' + endpoint)
  url.search = new URLSearchParams({
    filters: filters.join(' AND '),
    fields,
    limit: String(limit),
    offset: String(offset),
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

async function collectFdicRecords(endpoint, filters, fields, includeSnapshot = () => true, pageLimit = Infinity) {
  const records = []
  const pageSize = 1000
  let sourceUrl
  let snapshotDate
  let total
  let pages = 0
  do {
    if (pages >= pageLimit) {
      const error = new Error('FDIC page limit exceeded for a question')
      error.status = 422
      throw error
    }
    const result = await queryFdic(endpoint, filters, fields, pageSize, records.length)
    pages += 1
    sourceUrl ??= result.sourceUrl
    const indexDate = result.meta.index?.createTimestamp
    if (records.length && indexDate?.slice(0, 10) !== snapshotDate) {
      throw new Error('FDIC dataset refreshed while retrieving branch records')
    }
    snapshotDate = indexDate?.slice(0, 10)
    if (!includeSnapshot(snapshotDate)) return { records: [], snapshotDate }
    total = result.meta.total
    if (!result.data.length && records.length < total) {
      throw new Error('FDIC returned an incomplete page of branch records')
    }
    records.push(...result.data.map(({ data }) => data))
  } while (records.length < total)
  return { records, snapshotDate, sourceUrl }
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

function institutionDate(value) {
  const parts = value?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  return parts ? parts[3] + '-' + parts[1] + '-' + parts[2] : value?.slice(0, 10)
}

async function searchAllBranches({ bankName = '', state, startDate, endDate }, pageLimit) {
  const match = await resolveBank(bankName)
  if (match.error) return match

  const certificateFilter = 'CERT:' + match.certificate
  const bank = match.bank ?? (await findFdicEvidence('institutions', [certificateFilter], institutionFields)).record
  if (!bank) throw new Error('FDIC did not return the matched institution record')

  const established = institutionDate(bank.ESTYMD)
  const closed = String(bank.ACTIVE) === '0' ? institutionDate(bank.ENDEFYMD) : undefined
  if (established && established > startDate) startDate = established
  if (closed && closed < endDate) endDate = closed
  if (startDate > endDate) return { institutions: [], total: 0 }

  const branches = new Map()
  const sources = []
  function addBranch(id, { date, name, address, city, zip, opened, closed, latitude, longitude }) {
    const key = id > 0 ? String(id) : [address, city, zip, name]
      .map((value) => String(value ?? '').trim().toUpperCase()).join('|')
    const previous = branches.get(key)
    const latest = !previous || date >= previous.lastSeen
    const positions = previous?.positions ?? []
    const lat = Number(latitude)
    const lng = Number(longitude)
    if (Math.abs(lat) > 0 && Math.abs(lat) <= 90 && Math.abs(lng) > 0 && Math.abs(lng) <= 180) {
      positions.push({ date, lat, lng, name, address, city, zip })
    }
    branches.set(key, {
      id: key,
      name: (latest && name) || previous?.name,
      address: (latest && address) || previous?.address,
      city: (latest && city) || previous?.city,
      zip: (latest && zip) || previous?.zip,
      firstSeen: !previous || date < previous.firstSeen ? date : previous.firstSeen,
      lastSeen: latest ? date : previous.lastSeen,
      opened: opened || previous?.opened,
      closed: closed || previous?.closed,
      positions,
    })
  }

  const firstYear = Number(startDate.slice(0, 4)) + Number(startDate.slice(5) > '06-30')
  const lastYear = Number(endDate.slice(0, 4)) - Number(endDate.slice(5) < '06-30')
  if (firstYear <= lastYear) {
    const { records, sourceUrl } = await collectFdicRecords('sod', [
      certificateFilter, 'STALPBR:' + state, 'YEAR:[' + firstYear + ' TO ' + lastYear + ']',
    ], 'UNINUMBR,YEAR,NAMEBR,ADDRESBR,CITYBR,ZIPBR,SIMS_LATITUDE,SIMS_LONGITUDE', undefined, pageLimit)
    if (records.length) sources.push({ id: 'sod', label: 'FDIC Summary of Deposits · Branch snapshots', url: sourceUrl })
    for (const row of records) {
      addBranch(row.UNINUMBR, {
        date: row.YEAR + '-06-30', name: row.NAMEBR, address: row.ADDRESBR, city: row.CITYBR, zip: row.ZIPBR,
        latitude: row.SIMS_LATITUDE, longitude: row.SIMS_LONGITUDE,
      })
    }
  }

  const { records: events, sourceUrl: historyUrl } = await collectFdicRecords('history', [
    certificateFilter, 'OFF_PSTALP:' + state,
    'EFFDATE:[' + startDate + ' TO ' + endDate + ']', 'CHANGECODE:(711 OR 721)',
  ], 'UNINUM,EFFDATE,CHANGECODE,OFF_NAME,OFF_PADDR,OFF_PCITY,OFF_PZIP5,OFF_LATITUDE,OFF_LONGITUDE', undefined, pageLimit)
  if (events.length) sources.push({ id: 'history', label: 'FDIC BankFind · Branch opening and closing records', url: historyUrl })
  for (const event of events) {
    const date = event.EFFDATE.slice(0, 10)
    addBranch(event.UNINUM, {
      date, name: event.OFF_NAME, address: event.OFF_PADDR, city: event.OFF_PCITY, zip: event.OFF_PZIP5,
      opened: Number(event.CHANGECODE) === 711 ? date : undefined,
      closed: Number(event.CHANGECODE) === 721 ? date : undefined,
      latitude: event.OFF_LATITUDE, longitude: event.OFF_LONGITUDE,
    })
  }

  const { records: offices, snapshotDate, sourceUrl: locationsUrl } = await collectFdicRecords(
    'locations', [certificateFilter, 'STALP:' + state], 'UNINUM,OFFNAME,ADDRESS,CITY,ZIP,LATITUDE,LONGITUDE',
    (date) => Boolean(date && startDate <= date && date <= endDate),
    pageLimit,
  )
  if (offices.length) sources.push({ id: 'locations', label: 'FDIC BankFind · Active branch locations', url: locationsUrl })
  for (const office of offices) {
    addBranch(office.UNINUM, {
      date: snapshotDate, name: office.OFFNAME, address: office.ADDRESS, city: office.CITY, zip: office.ZIP,
      latitude: office.LATITUDE, longitude: office.LONGITUDE,
    })
  }

  const branchList = [...branches.values()].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
  for (const branch of branchList) branch.positions.sort((a, b) => a.date.localeCompare(b.date))
  return {
    institutions: branchList.length ? [{ ...bank, branchState: state, branches: branchList, dateRange: { startDate, endDate } }] : [],
    total: branchList.length ? 1 : 0,
    sources,
  }
}

async function answerMostBranchesByCity(filters) {
  const result = await searchAllBranches(filters, 4)
  if (result.error) return result
  const bank = result.institutions[0]
  if (!bank) return { answer: 'I found no FDIC branch records for the selected bank, state, and dates.', sources: [] }

  const counts = new Map()
  for (const branch of bank.branches) {
    const city = branch.city?.trim()
    if (!city) continue
    const key = city.toUpperCase()
    const entry = counts.get(key)
    counts.set(key, { city: entry?.city ?? city, count: (entry?.count ?? 0) + 1 })
  }
  const cities = [...counts.values()].sort((a, b) => b.count - a.count || a.city.localeCompare(b.city))
  if (!cities.length) return { answer: 'The matching FDIC branch records did not include city names.', sources: result.sources }

  const { count } = cities[0]
  const leaders = cities.filter((city) => city.count === count).map((city) => city.city)
  const summary = leaders.length === 1
    ? leaders[0] + ' had the most matching branches (' + count + ').'
    : new Intl.ListFormat('en-US').format(leaders) + ' tied for the most matching branches (' + count + ' each).'
  return {
    answer: 'For ' + bank.NAME + ' in ' + filters.state + ' from ' + filters.startDate + ' through ' + filters.endDate
      + ', ' + summary + ' Each distinct branch is counted in its last recorded city within the date range.',
    sources: result.sources,
  }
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

async function getQuestionRecords(bank, { state, startDate, endDate }, lookup) {
  const certificate = 'CERT:' + bank.CERT
  const institutionUrl = new URL('https://api.fdic.gov/banks/institutions')
  institutionUrl.search = new URLSearchParams({ filters: certificate, limit: '1', format: 'json' })
  const records = [{
    id: 'institution', label: 'FDIC institution record · ' + bank.NAME, url: institutionUrl.href, data: bank,
  }]
  if (lookup === 'institution') return records

  if (lookup === 'branch_activity') {
    const activity = await findBankActivity(bank.CERT, state, startDate, endDate)
    if (activity) {
      const { sourceUrl, ...example } = activity
      records.push({ id: 'branch', label: example.evidence, url: sourceUrl, data: { example } })
    }
    return records
  }

  const events = { openings: '711', closures: '721', relocations: '520' }
  const locations = lookup === 'current_locations'
  const result = locations
    ? await queryFdic('locations', [certificate, 'STALP:' + state], 'OFFNAME,ADDRESS,CITY,STALP,ZIP,ESTYMD', 10)
    : await queryFdic('history', [
      certificate, 'OFF_PSTALP:' + state, 'EFFDATE:[' + startDate + ' TO ' + endDate + ']',
      'CHANGECODE:' + events[lookup],
    ], 'OFF_NAME,OFF_PADDR,OFF_PCITY,OFF_PSTALP,EFFDATE,CHANGECODE_DESC,FRM_OFF_PADDR,FRM_OFF_PCITY', 10)
  records.push({
    id: 'branch',
    label: locations ? 'FDIC active branch listing' : 'FDIC branch ' + lookup,
    url: result.sourceUrl,
    data: {
      coverage: locations ? 'Current snapshot, independent of selected historical dates' : 'Events within selected dates',
      snapshot: locations ? result.meta.index?.createTimestamp : undefined,
      totalMatchingRecords: result.meta.total,
      sample: result.data.map(({ data }) => data),
    },
  })
  return records
}

app.get('/api/institutions', async (req, res) => {
  const error = filterError(req.query)
  if (error) return res.status(400).json({ error })
  try {
    const result = await searchAllBranches(req.query)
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
    const normalizedQuestion = normalizeBankName(question)
    if (/^(?:in which city are most of (?:the )?(?:banks|branches) located|which city (?:has|had) the most (?:bank )?branches)\??$/.test(normalizedQuestion)) {
      const result = await answerMostBranchesByCity(filters)
      if (result.error) return res.status(422).json({ error: result.error })
      return res.json(result)
    }
    const openingQuestion = normalizedQuestion.match(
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

    const plan = await planBankQuestion(question.trim(), filters)
    if (!plan) return res.json({ answer: scopeMessage, sources: [] })
    const match = await resolveBank(filters.bankName ?? '')
    if (match.error) return res.status(422).json({ error: match.error })
    const bank = match.bank ?? (await findFdicEvidence(
      'institutions', ['CERT:' + match.certificate], institutionFields,
    )).record
    if (!bank) throw new Error('FDIC did not return the matched institution record')

    const records = await getQuestionRecords(bank, filters, plan.fdicLookup)
    const webRecords = await searchBankWeb(bank.NAME, filters, plan.webTopic).catch((error) => {
      console.error('Optional public web lookup failed:', error.message)
      return []
    })
    res.json(await answerBankQuestion(question.trim(), filters, [...records, ...webRecords]))
  } catch (error) {
    if (error.status === 429) {
      if (error.retryAfter) res.set('Retry-After', error.retryAfter)
      return res.status(429).json({ error: 'A data provider is limiting requests. Wait before trying again.' })
    }
    console.error('Bank question failed:', error.message)
    if (error.status === 422) {
      return res.status(422).json({ error: 'This question needs too many FDIC records. Try a shorter date range.' })
    }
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

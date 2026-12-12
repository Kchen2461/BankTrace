const express = require('express')
const app = express()
const wellsFargoCertificate = 3511

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

async function findFdicEvidence(endpoint, filters, fields) {
  const url = new URL('https://api.fdic.gov/banks/' + endpoint)
  url.search = new URLSearchParams({
    filters: ['CERT:' + wellsFargoCertificate, ...filters].join(' AND '),
    fields,
    limit: '1',
    format: 'json',
  })

  const response = await fetch(url, { signal: AbortSignal.timeout(12000) })
  if (!response.ok) {
    const error = new Error('FDIC returned HTTP ' + response.status)
    error.status = response.status
    error.retryAfter = response.headers.get('retry-after')
    throw error
  }
  const result = await response.json()
  return { record: result.data[0]?.data, snapshotDate: result.meta?.index?.createTimestamp?.slice(0, 10) }
}

async function findWellsFargoActivity(state, startDate, endDate) {
  const firstYear = Number(startDate.slice(0, 4)) + Number(startDate.slice(5) > '06-30')
  const lastYear = Number(endDate.slice(0, 4)) - Number(endDate.slice(5) < '06-30')
  if (firstYear <= lastYear) {
    const { record } = await findFdicEvidence('sod', [
      'STALPBR:' + state, 'YEAR:[' + firstYear + ' TO ' + lastYear + ']',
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
      }
    }
  }

  const { record: event } = await findFdicEvidence('history', [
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
    }
  }

  const { record: office, snapshotDate } = await findFdicEvidence('locations', [
    'STALP:' + state,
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
    }
  }

  return null
}

app.get('/api/institutions', async (req, res) => {
  const { state, startDate, endDate } = req.query
  if (typeof state !== 'string' || !/^[A-Z]{2}$/.test(state)) {
    return res.status(400).json({ error: 'Select a state.' })
  }
  if (!isValidDate(startDate) || !isValidDate(endDate) || startDate < '2010-01-01' || endDate < startDate) {
    return res.status(400).json({ error: 'Choose a valid date range starting on or after January 1, 2010.' })
  }

  try {
    const activity = await findWellsFargoActivity(state, startDate, endDate)
    if (!activity) return res.json({ institutions: [], total: 0 })

    const { record: bank } = await findFdicEvidence(
      'institutions', [], 'NAME,CERT,ESTYMD,ENDEFYMD,ACTIVE',
    )
    if (!bank) throw new Error('FDIC did not return the Wells Fargo institution record')

    res.json({ institutions: [{ ...bank, activity: { ...activity, state } }], total: 1 })
  } catch (error) {
    if (error.status === 429) {
      if (error.retryAfter) res.set('Retry-After', error.retryAfter)
      return res.status(429).json({ error: 'The FDIC is limiting requests. Wait before searching again.' })
    }
    console.error('FDIC activity request failed:', error.message)
    res.status(502).json({ error: 'Could not load FDIC records. Please try again.' })
  }
})

const port = Number(process.env.PORT || 3000)
const server = app.listen(port, () => console.log('BankTrace API listening on port ' + server.address().port))

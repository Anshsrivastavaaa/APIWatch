import type { Check, Service } from '../api'
import { Badge } from './Feedback'

export function describe(check: Check, service: Service) {
  const rule = service.rule
  const type = rule && (['array', 'object'].includes(rule.type) ? 'an ' : 'a ') + rule.type
  if (check.passed) return rule ? rule.field + ' is ' + type : 'HTTP status matched'
  switch (check.reason) {
    case 'WRONG_TYPE': return 'Expected ' + rule?.field + ' to be ' + type + ', received ' + check.observedType
    case 'MISSING_FIELD': return 'Missing field “' + rule?.field + '”'
    case 'HTTP_STATUS': return 'Expected HTTP ' + service.expectedStatus
    case 'BODY_LIMIT': return 'Response exceeded 64 KiB'
    case 'TIMEOUT': return 'Target exceeded the response deadline'
    case 'REDIRECT': return 'Target returned a redirect'
    case 'INVALID_JSON': return 'Response contained invalid JSON'
    case 'CONTENT_TYPE': return 'Expected a JSON content type'
    default: return 'Could not reach the target'
  }
}

export function Observation({ check, service }: { check: Check, service: Service }) {
  return <div className="observation">
    <code>{check.httpStatus ? 'HTTP ' + check.httpStatus : check.reason === 'TIMEOUT' ? 'Timeout' : 'No response'}</code>
    <Badge state={check.passed ? 'passed' : 'failed'} />
    <span className={check.passed ? '' : 'reason'}>{describe(check, service)}</span>
  </div>
}

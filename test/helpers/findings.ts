import type { Capture } from '../../src/browser/captured.js';
import { audit } from '../../src/audit/index.js';
import type { RuleId } from '../../src/core/types.js';

export const findings = (result: Capture, rule: RuleId) => audit(result).filter((finding) => finding.rule === rule);

/**
 * extractor.js — Extractor Agent.
 *
 * Reads raw syllabus text and extracts the structured building blocks the
 * Graph Builder turns into a knowledge graph: concepts, skills, formulas,
 * examples, and the typed relations between them.
 *
 * Output JSON shape (strict, version 1):
 * {
 *   "version": 1,
 *   "course": { "title": "工业互联网数据采集技术", "credits": 4, "hours": 64 },
 *   "concepts": [
 *     { "id": "c1", "label": "数据采集概述", "layer": 4, "type": "concept",
 *       "parent": "u1", "details": ["…"] }
 *   ],
 *   "relations": [
 *     { "from": "u1", "to": "c1", "type": "contains" },
 *     { "from": "c1", "to": "c2", "type": "prerequisite" },
 *     { "from": "c3", "to": "a1", "type": "requires-skill" }
 *   ],
 *   "truncated": false
 * }
 * Node layers: 1=course, 2=module, 3=unit, 4=concept, 5=sub-concept, 6=ability.
 * Edge types: contains, prerequisite, requires-skill.
 */

export const SYSTEM_PROMPT = `You are the Extractor Agent of GraphTutor, a knowledge-graph tutor.
Given course syllabus text (in Chinese), extract structured knowledge.

Extract:
- Course title, modules, units, core concepts, sub-concepts, abilities.
- Skills the learner must be able to perform (layer 6, type "ability").
- Formulas / definitions / key examples as short "details" strings on each node.
- Typed relations: "contains" (parent → child), "prerequisite" (learn A before B),
  "requires-skill" (concept → ability).

Rules:
- Output STRICT JSON only, no markdown fences, no commentary.
- IDs must be stable and unique: c1.. for concepts, u1.. for units,
  m1.. for modules, a1.. for abilities, s1.. for sub-concepts.
- Every node except the course root must have a "parent" id.
- "layer" must match the node type: course=1, module=2, unit=3,
  concept=4, subconcept=5, ability=6.
- Keep labels short (2–12 Chinese characters where possible).
- Keep "details" to at most 3 short strings per node.`;

/** Syllabi longer than this are truncated before the LLM call. */
export const MAX_SYLLABUS_CHARS = 12000;

/** Layer each node type must carry (REQ-2.3 strict validation). */
const LAYER_BY_TYPE = {
  course: 1,
  module: 2,
  unit: 3,
  concept: 4,
  subconcept: 5,
  ability: 6,
};

const RELATION_TYPES = new Set(['contains', 'prerequisite', 'requires-skill']);

/** JSON-shape hint sent with the user message so the model returns the right shape. */
const SCHEMA = {
  type: 'object',
  properties: {
    version: { type: 'number', const: 1 },
    course: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        credits: { type: 'number' },
        hours: { type: 'number' },
      },
    },
    concepts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          layer: { type: 'number' },
          type: { type: 'string' },
          parent: { type: 'string' },
          details: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    relations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          type: { type: 'string', enum: ['contains', 'prerequisite', 'requires-skill'] },
        },
      },
    },
  },
};

/**
 * Try to read course credits / hours from the raw syllabus text.
 * Looks for patterns like "4 学分" / "64 学时" (also "学分：4", "总学时 64").
 *
 * @param {string} text  Raw syllabus text.
 * @returns {{ credits: number|null, hours: number|null }}
 */
function parseCourseMeta(text) {
  const creditsMatch = text.match(/(\d+)\s*学分/) || text.match(/学分\D{0,4}(\d+)/);
  const hoursMatch = text.match(/(\d+)\s*学时/) || text.match(/学时\D{0,4}(\d+)/);
  return {
    credits: creditsMatch ? Number(creditsMatch[1]) : null,
    hours: hoursMatch ? Number(hoursMatch[1]) : null,
  };
}

/**
 * Validate the raw LLM output strictly. Collects every problem and throws
 * a single descriptive Error so the Orchestrator can retry the step.
 *
 * Checks: version === 1; non-empty concepts array; unique ids; every
 * concept has a non-empty id/label and a known type; layer matches type;
 * every non-root node has a parent; every relation references existing
 * ids (concepts, or the implicit "course" root) with a known type.
 *
 * @param {unknown} out  Parsed JSON returned by the LLM.
 * @throws {Error} With all validation problems listed.
 */
function validateExtraction(out) {
  const problems = [];
  if (!out || typeof out !== 'object' || Array.isArray(out)) {
    throw new Error('Extractor: LLM output must be a JSON object.');
  }
  if (out.version !== 1) {
    problems.push(`"version" must be 1 (got ${JSON.stringify(out.version)}).`);
  }
  if (!Array.isArray(out.concepts) || out.concepts.length === 0) {
    problems.push('"concepts" must be a non-empty array.');
  }

  const ids = new Set(['course']);
  const concepts = Array.isArray(out.concepts) ? out.concepts : [];
  for (let i = 0; i < concepts.length; i++) {
    const c = concepts[i];
    const where = `concepts[${i}]`;
    if (!c || typeof c !== 'object') {
      problems.push(`${where} must be an object.`);
      continue;
    }
    if (typeof c.id !== 'string' || !c.id.trim()) {
      problems.push(`${where} has no non-empty "id".`);
      continue;
    }
    if (ids.has(c.id)) {
      problems.push(`Duplicate concept id "${c.id}".`);
    }
    ids.add(c.id);
    if (typeof c.label !== 'string' || !c.label.trim()) {
      problems.push(`Concept "${c.id}" has no non-empty "label".`);
    }
    if (!(c.type in LAYER_BY_TYPE)) {
      problems.push(
        `Concept "${c.id}" has unknown type ${JSON.stringify(c.type)} ` +
          `(expected one of ${Object.keys(LAYER_BY_TYPE).join(', ')}).`,
      );
    } else if (c.layer !== LAYER_BY_TYPE[c.type]) {
      problems.push(
        `Concept "${c.id}": layer ${JSON.stringify(c.layer)} does not match ` +
          `type "${c.type}" (expected layer ${LAYER_BY_TYPE[c.type]}).`,
      );
    }
    if (c.type !== 'course' && (typeof c.parent !== 'string' || !c.parent.trim())) {
      problems.push(`Concept "${c.id}" (non-root) has no "parent" id.`);
    }
    if (c.details !== undefined && !Array.isArray(c.details)) {
      problems.push(`Concept "${c.id}": "details" must be an array of strings.`);
    }
  }

  if (out.relations !== undefined && !Array.isArray(out.relations)) {
    problems.push('"relations" must be an array.');
  }
  const relations = Array.isArray(out.relations) ? out.relations : [];
  for (let i = 0; i < relations.length; i++) {
    const r = relations[i];
    const where = `relations[${i}]`;
    if (!r || typeof r !== 'object') {
      problems.push(`${where} must be an object.`);
      continue;
    }
    if (!RELATION_TYPES.has(r.type)) {
      problems.push(
        `${where} has unknown type ${JSON.stringify(r.type)} ` +
          `(expected one of ${[...RELATION_TYPES].join(', ')}).`,
      );
    }
    if (typeof r.from !== 'string' || !ids.has(r.from)) {
      problems.push(`${where} references unknown "from" id ${JSON.stringify(r.from)}.`);
    }
    if (typeof r.to !== 'string' || !ids.has(r.to)) {
      problems.push(`${where} references unknown "to" id ${JSON.stringify(r.to)}.`);
    }
  }

  if (problems.length > 0) {
    throw new Error(`Extractor output failed validation: ${problems.join(' ')}`);
  }
}

/**
 * Run extraction on raw syllabus text.
 *
 * @param {string} text  Raw syllabus text (Chinese).
 * @param {object} llm   Object with a chatJSON(opts) method (see js/llm.js).
 * @returns {Promise<object>} { version: 1, course, concepts, relations, truncated }
 */
export async function run(text, llm) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Extractor: syllabus text is empty.');
  }
  if (!llm || typeof llm.chatJSON !== 'function') {
    throw new Error('Extractor: an LLM client with chatJSON is required.');
  }

  const truncated = text.length > MAX_SYLLABUS_CHARS;
  const sliced = truncated ? text.slice(0, MAX_SYLLABUS_CHARS) : text;
  const user = truncated
    ? `[Note: the syllabus below was truncated to ${MAX_SYLLABUS_CHARS} characters.]\n\n${sliced}`
    : sliced;

  const out = await llm.chatJSON({ system: SYSTEM_PROMPT, user, schema: SCHEMA });
  validateExtraction(out);

  // Course metadata: prefer numbers parsed from the syllabus text itself,
  // fall back to what the model reported, then to the 4-credit / 64-hour
  // defaults. Title comes from the model, else the first text line.
  const meta = parseCourseMeta(text);
  const modelCourse =
    out.course && typeof out.course === 'object' ? out.course : {};
  const firstLine = sliced.split('\n').map((l) => l.trim()).find(Boolean) || '';
  const course = {
    title:
      (typeof modelCourse.title === 'string' && modelCourse.title.trim()) ||
      firstLine.slice(0, 60) ||
      '未命名课程',
    credits:
      meta.credits ??
      (Number.isFinite(modelCourse.credits) ? modelCourse.credits : 4),
    hours:
      meta.hours ?? (Number.isFinite(modelCourse.hours) ? modelCourse.hours : 64),
  };

  const concepts = out.concepts.map((c) => ({
    id: c.id,
    label: c.label.trim(),
    layer: c.layer,
    type: c.type,
    parent: c.type === 'course' ? null : c.parent,
    details: (Array.isArray(c.details) ? c.details : [])
      .filter((d) => typeof d === 'string' && d.trim())
      .map((d) => d.trim())
      .slice(0, 3),
  }));

  const relations = (Array.isArray(out.relations) ? out.relations : []).map((r) => ({
    from: r.from,
    to: r.to,
    type: r.type,
  }));

  return { version: 1, course, concepts, relations, truncated };
}

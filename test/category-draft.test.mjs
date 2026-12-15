import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCategoryPayload } from '../public/js/category-draft.mjs';
const category = (name, key = '', googleColorId = 2) => ({ name, key, googleColorId });
test('renaming preserves saved keys and new keys never collide even before saved rows', () => {
  const result = buildCategoryPayload([category('Examen'), category('Universidad', 'examen')]);
  assert.deepEqual(result.map(({key,position}) => [key,position]), [['examen-2',0],['examen',1]]);
});
test('rejects empty, invalid, duplicate, or excessive drafts before writing', () => {
  for (const draft of [[], [category(' ')], [category('A','bad key')], [category('A','same'),category('B','same')], [category('Exámen'),category('Examen')], [category('A','',99)], Array.from({length:13},(_,i)=>category('A'+i))]) {
    assert.throws(() => buildCategoryPayload(draft));
  }
});
test('normalizes name and serializes position and color without UI state', () => {
  assert.deepEqual(buildCategoryPayload([{...category('  Mi   proyecto ', '', '7'),_uiId:'local'}]), [{name:'Mi proyecto',key:'mi-proyecto',googleColorId:7,position:0}]);
});

const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0;
  let total = 0;
  const fail = message => { failures++; console.log('  FAIL', message); };
  const eq = (label, got, expected) => {
    total++;
    if (got !== expected) fail(`[${label}] got "${got}" expected "${expected}"`);
  };

  const App = {};
  const ctx = loadScripts(['data.js', 'app-save.js'], { App });
  const ideologies = `
    <li Class="Ideo">
      <id>10</id>
      <name>Test ideology</name>
      <precepts>
        <li Class="Precept_Role"><def>IdeoRole_AnimalsSpecialist</def><name>Animal keeper</name><chosenPawns /></li>
        <li Class="Precept_Role"><def>IdeoRole_PlantSpecialist</def><name>Cultivation scientist</name><chosenPawns><li><pawn>Thing_Human200</pawn></li></chosenPawns></li>
        <li Class="Precept_Role"><def>IdeoRole_ShootingSpecialist</def><name>Marksman</name><chosenPawns /></li>
        <li Class="Precept_Role"><def>VME_IdeoRole_Commissar</def><name>Hatemonger</name><chosenPawn><pawn>Thing_Human100</pawn></chosenPawn></li>
      </precepts>
    </li>
    <li Class="Ideo">
      <id>11</id>
      <name>Other ideology</name>
      <precepts>
        <li Class="Precept_Role"><def>IdeoRole_ShootingSpecialist</def><name>Marksman</name><chosenPawns><li><pawn>Thing_Human300</pawn></li></chosenPawns></li>
      </precepts>
    </li>`;

  const result = ctx.App._extractIdeologyRoleAssignments(ideologies);
  eq('singular plant role maps to plants', result.Ideo_10.Thing_Human200.appRole, 'plants');
  eq('plant role keeps exact definition', result.Ideo_10.Thing_Human200.def, 'IdeoRole_PlantSpecialist');
  eq('empty animal role does not steal plant pawn', result.Ideo_10.Thing_Human200.appRole === 'animal', false);
  eq('unknown modded role has no invented app role', result.Ideo_10.Thing_Human100.appRole, '');
  eq('unknown modded role keeps definition', result.Ideo_10.Thing_Human100.def, 'VME_IdeoRole_Commissar');
  eq('unknown modded role keeps display name', result.Ideo_10.Thing_Human100.name, 'Hatemonger');
  eq('empty shooting role does not steal following pawn', result.Ideo_10.Thing_Human100.appRole === 'shooting', false);
  eq('role assignment stays in its ideology', result.Ideo_10.Thing_Human300, undefined);
  eq('second ideology receives its own assignment', result.Ideo_11.Thing_Human300.appRole, 'shooting');

  return { name: 'ideology role parser', failures, total };
};

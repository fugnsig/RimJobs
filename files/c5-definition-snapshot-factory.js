/** C5-owned production bridge from definition scanner output to immutable registry snapshot. */
const C5DefinitionSnapshotFactory = (() => {
  function freeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.values(value).forEach(freeze);
    return Object.freeze(value);
  }

  // Only an exact verified build (C5VerifiedRuntimes) gets a contract. Anything
  // else is incompatible and C5 consumers fall back to legacy-compatible values.
  function runtimeCompatibility(provider) {
    const expected = C5RuntimeContract.runtime;
    const verified = C5VerifiedRuntimes.builds.map(build => build.runtime);
    const actual = provider && provider.runtimeFingerprint;
    if (!actual || typeof actual !== 'object') {
      return freeze({ state: 'unknown', reason: 'missingRuntimeFingerprint', expected, verified, actual: null });
    }
    const selection = C5VerifiedRuntimes.select(actual);
    if (!selection.contract) {
      return freeze({ state: 'incompatible', reason: selection.versionKnown
        ? 'runtimeAssemblyMismatch' : 'runtimeVersionMismatch', expected, verified, actual });
    }
    return freeze({ state: 'compatible', reason: null, expected: selection.build.runtime,
      verified, actual, basis: selection.build.basis });
  }

  function createSnapshot(effectivenessProvider) {
    if (!effectivenessProvider || effectivenessProvider.pawnIndependent !== true) return null;
    if (runtimeCompatibility(effectivenessProvider).state !== 'compatible') return null;
    const contract = C5VerifiedRuntimes.select(effectivenessProvider.runtimeFingerprint).contract;
    return EffectivenessDefinitionRegistry.createSnapshot(effectivenessProvider, contract);
  }

  return Object.freeze({ runtimeCompatibility, createSnapshot });
})();

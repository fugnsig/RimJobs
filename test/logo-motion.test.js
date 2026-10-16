const {
  DEFAULT_MOTION,
  estimateThrowVelocity,
  angularVelocityForMotion,
  advanceMotion
} = require('../logo-motion');

module.exports = function run() {
  let total = 0, failures = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL', label); }
  };

  const still = estimateThrowVelocity([{ x: 10, y: 10, t: 0 }], { x: 10, y: 10, t: 100 });
  check('stationary release has no momentum', still.speed === 0);

  const thrown = estimateThrowVelocity(
    [{ x: 0, y: 0, t: 0 }, { x: 90, y: 45, t: 90 }],
    { x: 100, y: 50, t: 100 }
  );
  check('recent drag becomes directional release velocity', thrown.vx > 0 && thrown.vy > 0);
  check('throw speed is derived in pixels per second', Math.abs(thrown.vx - 1000) < 1);

  const capped = estimateThrowVelocity([{ x: 0, y: 0, t: 0 }], { x: 1000, y: 0, t: 20 });
  check('extreme throws are capped', capped.speed === DEFAULT_MOTION.maximumThrowSpeed);

  const paused = estimateThrowVelocity([{ x: 0, y: 0, t: 0 }, { x: 300, y: 0, t: 50 }], { x: 300, y: 0, t: 500 });
  check('pausing before release does not launch stale momentum', paused.speed === 0);

  const perimeter = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  const base = { x: 95, y: 50, vx: 500, vy: 100, rotation: 0, ageMs: 0 };
  const bounced = advanceMotion(base, 0.05, perimeter);
  check('right perimeter collision clamps position', bounced.x === perimeter.maxX);
  check('right perimeter collision reverses horizontal velocity', bounced.bouncedX && bounced.vx < 0);
  check('unblocked vertical velocity keeps its direction', !bounced.bouncedY && bounced.vy > 0);
  check('friction reduces speed every step', bounced.speed < Math.hypot(base.vx, base.vy));
  check('travel rotates the logo', bounced.rotation !== 0);
  check('horizontal travel produces matching angular direction',
    angularVelocityForMotion(500, 20) > 0 && angularVelocityForMotion(-500, 20) < 0);

  const corner = advanceMotion({ x: 1, y: 1, vx: -500, vy: -500, rotation: 0, ageMs: 0 }, 0.05, perimeter);
  check('corner collision bounces both axes', corner.bouncedX && corner.bouncedY && corner.vx > 0 && corner.vy > 0);

  const expired = advanceMotion(
    { x: 50, y: 50, vx: 500, vy: 0, rotation: 0, ageMs: DEFAULT_MOTION.maximumDurationMs - 10 },
    0.05,
    perimeter
  );
  check('motion has a hard maximum duration', expired.stopped);

  return { name: 'floating logo throw physics', total, failures };
};

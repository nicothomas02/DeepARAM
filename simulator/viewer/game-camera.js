// The fight replay's camera: League of Legends' own in-game camera, so a replay looks like the game.
// One copy of these numbers for every renderer: the native renderer reads renderer/src/camera.hpp, which must
// hold the same values (tests/simulator/test_game_camera.py checks that they match).
//
// Riot doesn't publish the camera's numbers. These come from two independent re-creations of the game camera
// that agree with each other, so treat them as close, not exact:
//   - Skywalker144/LOLRL, web/static/camera.js: PITCH = 56, FOV = 40, DEFAULT_DISTANCE = 2250, MIN_DISTANCE = 1150
//     https://github.com/Skywalker144/LOLRL/blob/main/web/static/camera.js
//   - gpitot/Archer2, src/rendering/Camera.ts: no yaw, due south of the focus looking north, pitched about 56
//     degrees above the horizon ("LoL/WC3 both use about 56")  https://github.com/gpitot/Archer2/blob/main/src/rendering/Camera.ts
// Riot's own note on the camera (2014, the updated Summoner's Rift) says only that it narrowed the field of view
// and moved the camera back while keeping the zoom: https://archive.runeterra.net/na/summoners-rift/OEMWXfi9
// The game starts zoomed all the way out, so the default zoom is the maximum.
//
// Coordinates: game units. x along the lane (east), y across it (south is +y, toward the camera), h up.
// The camera sits south of the point it looks at, `distance` game units away along its line of sight.
(function (root) {
  const CAM = {
    fov: 40,             // vertical field of view, degrees (approximate)
    pitch: 56,           // degrees above the floor (approximate)
    zoomMin: 1150,       // closest zoom, game units from the point looked at (approximate)
    zoomDefault: 2250,   // the game's default and widest zoom (approximate)
    zoomMax: 2250,
    near: 50,
    far: 40000,
  };
  const rad = Math.PI / 180;
  const sp = Math.sin(CAM.pitch * rad), cp = Math.cos(CAM.pitch * rad);
  /** @typedef {{ x: number; y: number; d: number; W: number; H: number }} GameView */
  /** Px from the centre of the screen per unit of depth, for a canvas H px tall. @param {number} H */
  const focal = (H) => H / 2 / Math.tan((CAM.fov * rad) / 2);
  Object.assign(CAM, {
    sinPitch: sp,
    /** The eye in game units (x, y, h) for a view looking at (x, y) from distance d. @param {GameView} v */
    eye(v) { return { x: v.x, y: v.y + v.d * cp, h: v.d * sp }; },
    // A floor point (or one h above it) on screen, in px of a W x H canvas. Writes into out when given.
    /** @param {GameView} v @param {number} x @param {number} y @param {number} [h] @param {{x: number, y: number}} [out] */
    project(v, x, y, h, out) {
      // From the eye: right is +x; forward is (0, -cos, -sin) in (y, h); up is (0, -sin, cos).
      const dx = x - v.x, dy = y - (v.y + v.d * cp), dh = (h || 0) - v.d * sp;
      const z = Math.max(1e-3, -dy * cp - dh * sp), up = -dy * sp + dh * cp, f = focal(v.H) / z;
      const o = out || { x: 0, y: 0 };
      o.x = v.W / 2 + dx * f; o.y = v.H / 2 - up * f;
      return o;
    },
    // The floor point under a screen point (the inverse of project at h = 0).
    /** @param {GameView} v @param {number} px @param {number} py @param {{x: number, y: number}} [out] */
    unproject(v, px, py, out) {
      const F = focal(v.H), a = (px - v.W / 2) / F, b = (v.H / 2 - py) / F;
      // Ray direction: right * a + up * b + forward.
      const ry = -sp * b - cp, rh = cp * b - sp;
      const o = out || { x: 0, y: 0 };
      const s = rh < -1e-6 ? (v.d * sp) / -rh : 1e6;  // a ray at or above the horizon: far away
      o.x = v.x + a * s; o.y = v.y + v.d * cp + ry * s;
      return o;
    },
  });
  root.GameCamera = CAM;
})(typeof window !== "undefined" ? window : /** @type {any} */ (globalThis));

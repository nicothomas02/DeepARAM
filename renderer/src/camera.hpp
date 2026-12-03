// The fight replay's camera: League of Legends' own in-game camera, the native renderer's copy of
// simulator/viewer/game-camera.js. The two must hold the same numbers and the same maths; the test
// tests/simulator/test_game_camera.py compares the values and the projections.
//
// Riot doesn't publish the camera's numbers. These come from two independent re-creations of the game
// camera that agree with each other, so treat them as close, not exact (sources in game-camera.js):
//   - Skywalker144/LOLRL, web/static/camera.js: PITCH = 56, FOV = 40, DEFAULT_DISTANCE = 2250, MIN_DISTANCE = 1150
//   - gpitot/Archer2, src/rendering/Camera.ts: no yaw, due south of the focus looking north, pitched about 56 degrees
// The game starts zoomed all the way out, so the default zoom is the maximum.
//
// Coordinates: game units. x along the lane (east), y across it (south is +y, toward the camera), h up.
// The camera sits south of the point it looks at, `d` game units away along its line of sight.
#pragma once

#include <algorithm>
#include <cmath>

namespace game_camera {

constexpr double kFov = 40;            // vertical field of view, degrees (approximate)
constexpr double kPitch = 56;          // degrees above the floor (approximate)
constexpr double kZoomMin = 1150;      // closest zoom, game units from the point looked at (approximate)
constexpr double kZoomDefault = 2250;  // the game's default and widest zoom (approximate)
constexpr double kZoomMax = 2250;
constexpr double kNear = 50;
constexpr double kFar = 40000;

constexpr double kPi = 3.14159265358979323846;
constexpr double kRad = kPi / 180;

// Where the camera looks (floor point x, y), from how far (d), and the canvas it draws on (W x H px).
struct View { double x = 0, y = 0, d = kZoomDefault, W = 1, H = 1; };
struct Point { double x = 0, y = 0; };
struct Eye { double x = 0, y = 0, h = 0; };

inline double sin_pitch() { return std::sin(kPitch * kRad); }
inline double cos_pitch() { return std::cos(kPitch * kRad); }
// Px from the centre of the screen per unit of depth, for a canvas H px tall.
inline double focal(double H) { return H / 2 / std::tan(kFov * kRad / 2); }

// The eye in game units for a view.
inline Eye eye(const View& v) { return { v.x, v.y + v.d * cos_pitch(), v.d * sin_pitch() }; }

// A floor point (or one h above it) on screen, in px of a W x H canvas.
inline Point project(const View& v, double x, double y, double h = 0) {
    const double sp = sin_pitch(), cp = cos_pitch();
    // From the eye: right is +x; forward is (0, -cos, -sin) in (y, h); up is (0, -sin, cos).
    const double dx = x - v.x, dy = y - (v.y + v.d * cp), dh = h - v.d * sp;
    const double z = std::max(1e-3, -dy * cp - dh * sp), up = -dy * sp + dh * cp, f = focal(v.H) / z;
    return { v.W / 2 + dx * f, v.H / 2 - up * f };
}

// The floor point under a screen point (the inverse of project at h = 0).
inline Point unproject(const View& v, double px, double py) {
    const double sp = sin_pitch(), cp = cos_pitch(), F = focal(v.H);
    const double a = (px - v.W / 2) / F, b = (v.H / 2 - py) / F;
    const double ry = -sp * b - cp, rh = cp * b - sp;  // ray direction: right * a + up * b + forward
    const double s = rh < -1e-6 ? (v.d * sp) / -rh : 1e6;  // a ray at or above the horizon: far away
    return { v.x + a * s, v.y + v.d * cp + ry * s };
}

}  // namespace game_camera

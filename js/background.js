/**
 * Background: deep space and the Earth seen from low orbit.
 *
 * Drawn by one fragment shader on a full-screen quad. It is rendered into a
 * reduced-size texture and refreshed only every few frames (once on phones),
 * so its cost does not depend on the frame rate.
 */

export const backgroundVertex = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const backgroundFragment = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec2 uRes;

  // Direction towards the Sun in the background camera frame (upper left, behind the viewer)
  const vec3 SUN = vec3(-0.55, 0.45, 0.70);

  // Planet placement: radius and centre, seen from about 600 km
  const float R_EARTH = 6.0;
  const vec3 C_EARTH = vec3(0.0, -6.35, -3.0);

  // ---------- Noise ----------
  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float hash2(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x),
          mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x),
          mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }

  float fbm(vec3 p) {
    float a = 0.5;
    float s = 0.0;
    for (int i = 0; i < 5; i++) {
      s += a * noise3(p);
      p = p * 2.03 + vec3(1.7, 9.2, 3.1);
      a *= 0.5;
    }
    return s;
  }

  mat3 rotX(float a) {
    float c = cos(a), s = sin(a);
    return mat3(1, 0, 0, 0, c, s, 0, -s, c);
  }

  mat3 rotY(float a) {
    float c = cos(a), s = sin(a);
    return mat3(c, 0, -s, 0, 1, 0, s, 0, c);
  }

  // ---------- Deep space ----------
  vec3 starLayer(vec2 px, float cellSize, float threshold) {
    vec2 cell = floor(px / cellSize);
    float h = hash2(cell);
    if (h < threshold) return vec3(0.0);
    vec2 centre = vec2(hash2(cell + 7.1), hash2(cell + 3.7)) * 0.6 + 0.2;
    float d = length(fract(px / cellSize) - centre) * cellSize;
    float brightness = pow(hash2(cell + 1.3), 5.0) * 1.6 + 0.15;
    float twinkle = 0.85 + 0.15 * sin(uTime * (1.0 + 3.0 * h) + h * 60.0);
    vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.86, 0.70), hash2(cell + 9.9));
    return tint * brightness * twinkle * exp(-d * d * 1.6);
  }

  vec3 space(vec2 uv, vec2 px) {
    // Milky Way: a faint dusty band crossing the sky
    float across = dot(uv, normalize(vec2(0.42, 1.0))) + 0.05;
    float band = exp(-pow(across * 3.0, 2.0));
    float dust = smoothstep(0.35, 0.85, fbm(vec3(uv * 3.0, 1.0)));
    float lanes = 1.0 - 0.65 * smoothstep(0.55, 0.75, fbm(vec3(uv * 7.0, 5.0)));
    vec3 col = vec3(0.40, 0.44, 0.60) * band * dust * lanes * 0.10;

    // Stars: two layers, denser inside the band
    col += starLayer(px, 2.5, 0.9935 - band * 0.006);
    col += starLayer(px + 41.0, 6.0, 0.985) * 1.4;

    // Faint glare from the Sun, off frame at the upper left
    col += vec3(1.0, 0.95, 0.85) * 0.05 * pow(max(0.0, 1.0 - length(uv - vec2(-0.95, 0.6))), 3.0);
    return col;
  }

  // ---------- Earth ----------
  vec3 earthSurface(vec3 n, vec3 rd, vec3 L) {
    vec3 q = rotX(0.35) * rotY(uTime * 0.004) * n;

    // Continents from domain-warped noise
    vec3 warp = vec3(fbm(q * 11.0 + 1.3), fbm(q * 11.0 + 7.1), 0.0);
    float w = fbm(q * 8.0 + 0.9 * warp);
    float land = smoothstep(0.50, 0.53, w);
    float shelf = smoothstep(0.43, 0.50, w) * (1.0 - land);

    vec3 ocean = mix(vec3(0.020, 0.085, 0.200), vec3(0.050, 0.230, 0.360), shelf);

    float lat = abs(q.y);
    float veg = fbm(q * 26.0 + 3.0);
    float dryness = smoothstep(0.45, 0.62, veg + (0.25 - abs(lat - 0.28)) * 0.7);
    vec3 ground = mix(vec3(0.20, 0.27, 0.12), vec3(0.64, 0.52, 0.35), dryness);
    ground *= 0.8 + 0.4 * noise3(q * 90.0);

    vec3 surface = mix(ocean, ground, land);
    float ice = smoothstep(0.86, 0.92, lat + 0.05 * noise3(q * 30.0));
    surface = mix(surface, vec3(0.88, 0.91, 0.95), ice);

    // Clouds, their shadows on the ground, and the sun glint on the ocean
    vec3 qc = rotY(uTime * 0.007) * q;
    float clouds = smoothstep(0.56, 0.80, fbm(qc * 14.0) * 0.75 + fbm(qc * 42.0 + 4.0) * 0.35);
    float shadow = smoothstep(0.56, 0.80, fbm(qc * 14.0 - L * 0.012) * 0.75 + 0.17);

    float ndl = dot(n, L);
    float day = smoothstep(-0.06, 0.45, ndl);
    vec3 h = normalize(L - rd);
    float glint = pow(max(dot(n, h), 0.0), 90.0) * (1.0 - land) * (1.0 - clouds) * day;

    vec3 lit = surface * day * (1.0 - 0.45 * shadow);
    vec3 cloudColour = vec3(0.95, 0.96, 0.98) * (0.18 + 0.82 * day);
    vec3 col = mix(lit, cloudColour, clouds) + vec3(1.0, 0.94, 0.82) * glint * 0.9;

    // Atmosphere: haze over the disc and a bright blue limb
    float mu = clamp(dot(n, -rd), 0.0, 1.0);
    float rim = pow(1.0 - mu, 7.0);
    vec3 sky = vec3(0.30, 0.55, 1.0);
    col = mix(col, sky * (0.25 + 0.75 * day), 0.06 + rim * 0.75);
    col += sky * rim * 0.20 * day;
    return col;
  }

  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
    vec3 rd = normalize(rotX(-0.32) * vec3(uv, -1.5));
    vec3 L = normalize(SUN);

    float b = dot(rd, C_EARTH);
    float c = dot(C_EARTH, C_EARTH) - R_EARTH * R_EARTH;
    float disc = b * b - c;

    vec3 col;
    if (disc > 0.0) {
      vec3 p = rd * (b - sqrt(disc));
      col = earthSurface(normalize(p - C_EARTH), rd, L);
    } else {
      col = space(uv, gl_FragCoord.xy);

      // Glow of the atmosphere just above the horizon, on the sunlit side
      float height = length(cross(rd, C_EARTH)) - R_EARTH;
      vec3 nearest = normalize(rd * dot(rd, C_EARTH) - C_EARTH);
      float sunlit = smoothstep(-0.2, 0.6, dot(nearest, L));
      col += vec3(0.25, 0.50, 1.0) * exp(-max(height, 0.0) * 22.0) * 0.9 * sunlit;
      col += vec3(0.55, 0.75, 1.0) * exp(-max(height, 0.0) * 90.0) * 0.5 * sunlit;
    }

    // Soft roll-off of the highlights
    col = 1.0 - exp(-col * 1.6);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Shows the cached background texture, dimmed on the thermal side of the divider
export const quadVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const quadFragment = /* glsl */ `
  uniform sampler2D tMap;
  uniform float uDim;
  varying vec2 vUv;
  void main() {
    gl_FragColor = vec4(texture2D(tMap, vUv).rgb * uDim, 1.0);
  }
`;

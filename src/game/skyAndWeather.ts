/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import {
  BIOME_CONFIGS,
  type BiomeId,
  type TimeOfDayId,
  type WeatherId,
} from './types';

export interface SkyPalette {
  zenith: THREE.Color;
  horizon: THREE.Color;
  sunColor: THREE.Color;
  sunDir: THREE.Vector3;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fogDensityMult: number;
  starOpacity: number;
  cloudOpacity: number;
  cloudTint: THREE.Color;
  exposure: number;
  headlightsRecommended: boolean;
}

const TIME_HOURS: Record<TimeOfDayId, number> = {
  morning: 7.4,
  noon: 12.6,
  evening: 16.9,
  sunset: 18.6,
  night: 23.0,
};

export function getHourForTimePreset(preset: TimeOfDayId): number {
  return TIME_HOURS[preset];
}

export class SkyAndWeatherSystem {
  readonly skyMesh: THREE.Mesh;
  readonly skyMat: THREE.ShaderMaterial;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly oceanMesh: THREE.Mesh;
  readonly oceanMat: THREE.ShaderMaterial;
  readonly rainPoints: THREE.Points;
  readonly snowPoints: THREE.Points;
  readonly fog: THREE.FogExp2;

  private readonly rainCount = 1400;
  private readonly snowCount = 900;
  private readonly rainPos: Float32Array;
  private readonly snowPos: Float32Array;
  private readonly currentPalette: SkyPalette;

  constructor(scene: THREE.Scene, isSoftwareGl: boolean) {
    this.fog = new THREE.FogExp2(0xc7d8e2, 0.0022);
    scene.fog = this.fog;

    // 1. Custom GLSL Atmospheric Scattering Sky Dome (Sun + Horizon + Stars + Drifting Clouds)
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.4, 0.3, -0.8).normalize() },
        uZenith: { value: new THREE.Color('#6fa2a8') },
        uMidSky: { value: new THREE.Color('#cfd8be') },
        uHorizon: { value: new THREE.Color('#f4eab2') },
        uSunColor: { value: new THREE.Color('#fff0bd') },
        uCloudColor: { value: new THREE.Color('#f8f5e6') },
        uCloudOpacity: { value: 0.14 },
        uStarOpacity: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uZenith;
        uniform vec3 uMidSky;
        uniform vec3 uHorizon;
        uniform vec3 uSunColor;
        uniform vec3 uCloudColor;
        uniform float uCloudOpacity;
        uniform float uStarOpacity;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float s = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            s += a * noise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return s;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float elev = clamp(dir.y, 0.0, 1.0);
          // 3-stop smooth atmospheric gradient avoids yellow+blue turning muddy olive
          vec3 lowBand = mix(uHorizon, uMidSky, smoothstep(0.0, 0.24, elev));
          vec3 col = mix(lowBand, uZenith, smoothstep(0.18, 0.72, elev));

          // Subtle low Mie glow right near the horizon (never washes out upper corners)
          float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunAmt, 12.0) * 0.14;
          col += uSunColor * pow(sunAmt, 64.0) * 0.24;
          col += uSunColor * smoothstep(0.9988, 0.9997, sunAmt) * 0.42;

          // Subtle night stars
          if (uStarOpacity > 0.01 && dir.y > 0.04) {
            vec2 sp = dir.xz / (dir.y + 0.15) * 110.0;
            float st = hash21(floor(sp));
            if (st > 0.995) {
              float tw = 0.6 + 0.4 * sin(uTime * 2.0 + st * 40.0);
              col += vec3(0.85, 0.92, 1.0) * uStarOpacity * tw * smoothstep(0.04, 0.32, dir.y);
            }
          }

          // Soft drifting procedural clouds
          if (dir.y > 0.025 && uCloudOpacity > 0.02) {
            vec2 cuv = dir.xz / (dir.y + 0.22) * 1.55 + vec2(uTime * 0.008, uTime * 0.003);
            float c = fbm(cuv);
            float mask = smoothstep(0.45, 0.78, c) * smoothstep(0.025, 0.22, dir.y);
            vec3 cLit = uCloudColor * (0.85 + 0.35 * pow(sunAmt, 3.0));
            col = mix(col, cLit, mask * uCloudOpacity);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(950, 32, 20), this.skyMat);
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);

    // 2. Balanced Warm/Cool Outdoor Lighting Rig (1 shadow-casting DirectionalLight + HemisphereLight)
    this.sunLight = new THREE.DirectionalLight(0xffe6bd, 2.2);
    this.sunLight.castShadow = !isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x9bc4e8, 0x5c5b48, 0.85);
    scene.add(this.hemiLight);

    // 3. Coastal Ocean Plane with subtle GLSL shimmering waves
    this.oceanMat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uDeepColor: { value: new THREE.Color('#1a526e') },
        uShallowColor: { value: new THREE.Color('#3b899e') },
        uSunColor: { value: new THREE.Color('#ffe0ad') },
        uSunDir: { value: new THREE.Vector3(0.4, 0.3, -0.8).normalize() },
        uFogColor: { value: new THREE.Color('#b9d8e8') },
        uFogDensity: { value: 0.0018 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vWave;
        void main() {
          vec3 p = position;
          float w = sin(p.x * 0.06 + uTime * 0.9) * 0.45 + cos(p.z * 0.08 + uTime * 1.1) * 0.32;
          p.y += w;
          vWave = w;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec3 vWorldPos;
        varying float vWave;

        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 n = normalize(vec3(sin(vWorldPos.x * 0.16) * 0.12, 1.0, cos(vWorldPos.z * 0.18) * 0.12));
          float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
          vec3 col = mix(uDeepColor, uShallowColor, clamp(0.35 + vWave * 0.35 + fresnel * 0.5, 0.0, 1.0));
          vec3 refl = reflect(-normalize(uSunDir), n);
          float spec = pow(max(dot(viewDir, refl), 0.0), 42.0);
          col += uSunColor * spec * 0.72;

          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 0.94);
        }
      `,
    });
    const oceanGeo = new THREE.PlaneGeometry(1600, 1600, 40, 40);
    oceanGeo.rotateX(-Math.PI / 2);
    this.oceanMesh = new THREE.Mesh(oceanGeo, this.oceanMat);
    this.oceanMesh.visible = false;
    scene.add(this.oceanMesh);

    // 4. Pooled Rain Particle Field
    this.rainPos = new Float32Array(this.rainCount * 3);
    for (let i = 0; i < this.rainCount; i++) {
      this.rainPos[i * 3] = (Math.random() - 0.5) * 65;
      this.rainPos[i * 3 + 1] = Math.random() * 28;
      this.rainPos[i * 3 + 2] = (Math.random() - 0.5) * 65;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xcfe2f2,
      size: 0.24,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.rainPoints.frustumCulled = false;
    scene.add(this.rainPoints);

    // 5. Pooled Snow Particle Field
    this.snowPos = new Float32Array(this.snowCount * 3);
    for (let i = 0; i < this.snowCount; i++) {
      this.snowPos[i * 3] = (Math.random() - 0.5) * 70;
      this.snowPos[i * 3 + 1] = Math.random() * 26;
      this.snowPos[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    const snowMat = new THREE.PointsMaterial({
      color: 0xf0f6fc,
      size: 0.34,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.visible = false;
    this.snowPoints.frustumCulled = false;
    scene.add(this.snowPoints);

    this.currentPalette = {
      zenith: new THREE.Color('#2c5d8a'),
      horizon: new THREE.Color('#e6d2b8'),
      sunColor: new THREE.Color('#ffdca3'),
      sunDir: new THREE.Vector3(0.4, 0.3, -0.8).normalize(),
      sunIntensity: 2.0,
      hemiSky: new THREE.Color('#9bc4e8'),
      hemiGround: new THREE.Color('#5c5b48'),
      hemiIntensity: 0.85,
      fogDensityMult: 1.0,
      starOpacity: 0,
      cloudOpacity: 0.45,
      cloudTint: new THREE.Color('#f7eee2'),
      exposure: 1.08,
      headlightsRecommended: false,
    };
  }

  update(
    dt: number,
    elapsed: number,
    hour: number,
    weather: WeatherId,
    biomeId: BiomeId,
    carX: number,
    carY: number,
    carZ: number,
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer
  ): boolean {
    const biome = BIOME_CONFIGS[biomeId];
    // Sun arc from 0..24h (sun rises at 6, peaks at 12.5, sets at 19)
    const dayAngle = ((hour - 6) / 13) * Math.PI;
    const sunElev = Math.sin(dayAngle);
    const sunAzim = Math.cos(dayAngle);

    // Subtle elevation factor for lighting blending
    const isDay = Math.max(0, Math.min(1, (sunElev + 0.14) / 0.52));
    const dusk = Math.exp(-Math.pow((sunElev - 0.08) / 0.22, 2));

    const sx = sunAzim * 0.72;
    const sy = Math.max(-0.35, sunElev * 0.85);
    const sz = -0.68;
    this.currentPalette.sunDir.set(sx, Math.max(0.06, sy), sz).normalize();

    // Base sky colors tuned for clean pale teal-blue zenith -> airy cream mid -> butter-gold horizon
    // (matches golden-hour image_8ea67e4a.png) and airy cyan-white daylight (matches spring image_7c7493d9.png)
    const zNight = new THREE.Color('#091120');
    const zDay = new THREE.Color('#77c3e0');
    const zDusk = new THREE.Color('#7ba0a2');

    const mNight = new THREE.Color('#111d30');
    const mDay = new THREE.Color('#ccebf4');
    const mDusk = new THREE.Color('#d7dfbf');

    const hNight = new THREE.Color('#182438');
    const hDay = new THREE.Color(biomeId === 'green_hills' && hour >= 10 && hour <= 14.5 ? '#edf7f4' : biome.fogColorDay);
    const hDusk = new THREE.Color('#f5e8a8');

    const goldenHour = Math.exp(-Math.pow((hour - 16.9) / 2.2, 2));
    const sunsetRose = Math.exp(-Math.pow((hour - 18.6) / 1.15, 2));
    this.currentPalette.zenith
      .copy(zNight)
      .lerp(zDay, isDay)
      .lerp(zDusk, Math.max(dusk * 0.52, goldenHour * 0.88))
      .lerp(new THREE.Color('#9ea4c2'), sunsetRose * 0.72);
    const midSky = mNight
      .clone()
      .lerp(mDay, isDay)
      .lerp(mDusk, Math.max(dusk * 0.58, goldenHour * 0.88))
      .lerp(new THREE.Color('#f0c2bc'), sunsetRose * 0.82);
    this.currentPalette.horizon
      .copy(hNight)
      .lerp(hDay, isDay)
      .lerp(hDusk, Math.max(dusk * 0.68, goldenHour * 0.9))
      .lerp(new THREE.Color('#ffe0c4'), sunsetRose * 0.9);
    this.currentPalette.sunColor
      .set('#fff4dc')
      .lerp(new THREE.Color('#ffe2a3'), goldenHour * 0.55)
      .lerp(new THREE.Color('#ffd8bc'), Math.max(dusk * 0.42, sunsetRose * 0.68));
    this.currentPalette.cloudTint
      .set('#f8f7f0')
      .lerp(new THREE.Color('#fff2cb'), Math.max(dusk * 0.45, goldenHour * 0.42))
      .lerp(new THREE.Color('#ffd6cc'), sunsetRose * 0.94)
      .lerp(new THREE.Color('#3a4961'), (1 - isDay) * 0.8);

    // Low warm side-right sun direction so rolling hills stay sculpted and top-right HUD stays legible
    this.currentPalette.sunDir.set(0.84, Math.max(0.11, sy * 0.25), -0.32).normalize();

    // Weather adjustments
    let fogMult = 1.0;
    let lightMult = 1.0;
    let cloudOp = sunsetRose > 0.35 ? 0.58 : goldenHour > 0.35 ? 0.12 : 0.3;
    if (weather === 'cloudy') {
      cloudOp = 0.72;
      lightMult = 0.85;
      fogMult = 1.15;
    } else if (weather === 'overcast') {
      cloudOp = 0.94;
      lightMult = 0.72;
      fogMult = 1.32;
      this.currentPalette.zenith.lerp(new THREE.Color('#6a7b8c'), 0.68);
      midSky.lerp(new THREE.Color('#8e9fae'), 0.65);
      this.currentPalette.horizon.lerp(new THREE.Color('#aebbc7'), 0.62);
    } else if (weather === 'rain' || weather === 'heavy_rain') {
      const heavy = weather === 'heavy_rain';
      cloudOp = 0.94;
      lightMult = heavy ? 0.5 : 0.62;
      fogMult = heavy ? 2.1 : 1.65;
      this.currentPalette.zenith.lerp(new THREE.Color('#424e5c'), 0.72);
      midSky.lerp(new THREE.Color('#5c6977'), 0.7);
      this.currentPalette.horizon.lerp(new THREE.Color('#6f7d8b'), 0.68);
    } else if (weather === 'snow') {
      cloudOp = 0.88;
      lightMult = 0.76;
      fogMult = 2.05;
      this.currentPalette.zenith.lerp(new THREE.Color('#9eb0c2'), 0.65);
      midSky.lerp(new THREE.Color('#bac8d6'), 0.68);
      this.currentPalette.horizon.lerp(new THREE.Color('#c8d4e0'), 0.72);
    } else if (weather === 'fog') {
      cloudOp = 0.75;
      lightMult = 0.7;
      fogMult = 3.2;
      this.currentPalette.zenith.lerp(this.currentPalette.horizon, 0.55);
      midSky.lerp(this.currentPalette.horizon, 0.65);
    }

    // Apply sky shader uniforms
    this.skyMesh.position.set(carX, carY, carZ);
    this.skyMat.uniforms.uTime.value = elapsed;
    this.skyMat.uniforms.uSunDir.value.copy(this.currentPalette.sunDir);
    this.skyMat.uniforms.uZenith.value.copy(this.currentPalette.zenith);
    this.skyMat.uniforms.uMidSky.value.copy(midSky);
    this.skyMat.uniforms.uHorizon.value.copy(this.currentPalette.horizon);
    this.skyMat.uniforms.uSunColor.value.copy(this.currentPalette.sunColor);
    this.skyMat.uniforms.uCloudColor.value.copy(this.currentPalette.cloudTint);
    this.skyMat.uniforms.uCloudOpacity.value = cloudOp;
    this.skyMat.uniforms.uStarOpacity.value =
      Math.max(0, 1 - isDay * 2.2) * (weather === 'clear' || weather === 'cloudy' ? 1 : 0.2);

    // Sync scene background & horizon fog
    this.fog.color.copy(this.currentPalette.horizon);
    this.fog.density = biome.fogDensity * fogMult;
    scene.background = this.currentPalette.horizon;

    // Update lights following player position for rich sunlit hillside shading
    // Low side-raking sunlight creates dramatic sculptural rolling hills matching reference
    const sunOffX = this.currentPalette.sunDir.x * 95 + 40;
    const sunOffY = Math.max(22, this.currentPalette.sunDir.y * 82);
    const sunOffZ = this.currentPalette.sunDir.z * 95;
    this.sunLight.color.copy(this.currentPalette.sunColor);
    this.sunLight.intensity = Math.max(0.28, (isDay * 2.25 + dusk * 0.85) * lightMult);
    this.sunLight.position.set(carX + sunOffX, carY + sunOffY, carZ + sunOffZ);
    this.sunLight.target.position.set(carX, carY, carZ - 18);

    this.hemiLight.color.copy(this.currentPalette.zenith).lerp(new THREE.Color('#e8e6c8'), 0.32);
    this.hemiLight.groundColor.set(biome.terrainLowColor).lerp(new THREE.Color('#1d2024'), (1 - isDay) * 0.72);
    this.hemiLight.intensity = Math.max(0.25, (0.34 + isDay * 0.32) * lightMult);

    renderer.toneMappingExposure = 0.94 + isDay * 0.08 + (1 - isDay) * 0.12;

    // Ocean plane tracking for Coastal biome
    this.oceanMesh.visible = biome.hasOcean;
    if (biome.hasOcean) {
      this.oceanMesh.position.set(carX + 180, biome.oceanLevel, carZ);
      this.oceanMat.uniforms.uTime.value = elapsed;
      this.oceanMat.uniforms.uSunColor.value.copy(this.currentPalette.sunColor);
      this.oceanMat.uniforms.uSunDir.value.copy(this.currentPalette.sunDir);
      this.oceanMat.uniforms.uFogColor.value.copy(this.fog.color);
      this.oceanMat.uniforms.uFogDensity.value = this.fog.density;
    }

    // Rain particle update
    const isRain = weather === 'rain' || weather === 'heavy_rain';
    this.rainPoints.visible = isRain;
    if (isRain) {
      const fallSpeed = weather === 'heavy_rain' ? 32 : 22;
      this.rainPoints.position.set(carX, carY - 2, carZ);
      const attr = this.rainPoints.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < this.rainCount; i++) {
        let y = this.rainPos[i * 3 + 1] - fallSpeed * dt;
        if (y < -2) y += 28;
        this.rainPos[i * 3 + 1] = y;
      }
      attr.needsUpdate = true;
    }

    // Snow particle update
    const isSnow = weather === 'snow';
    this.snowPoints.visible = isSnow;
    if (isSnow) {
      this.snowPoints.position.set(carX, carY - 2, carZ);
      const attr = this.snowPoints.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < this.snowCount; i++) {
        let y = this.snowPos[i * 3 + 1] - 3.6 * dt;
        let x = this.snowPos[i * 3] + Math.sin(elapsed * 0.9 + i) * 0.8 * dt;
        if (y < -2) y += 26;
        if (x > 35) x -= 70;
        if (x < -35) x += 70;
        this.snowPos[i * 3] = x;
        this.snowPos[i * 3 + 1] = y;
      }
      attr.needsUpdate = true;
    }

    // Recommend headlights at dusk, night, heavy rain, fog, or snow
    return isDay < 0.42 || weather === 'heavy_rain' || weather === 'fog';
  }

  dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.oceanMesh.geometry.dispose();
    this.oceanMat.dispose();
    this.rainPoints.geometry.dispose();
    (this.rainPoints.material as THREE.Material).dispose();
    this.snowPoints.geometry.dispose();
    (this.snowPoints.material as THREE.Material).dispose();
  }
}

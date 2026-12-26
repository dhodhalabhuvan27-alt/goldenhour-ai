import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type {
  AmbulanceUnit,
  CameraPreset,
  CoordinatePoint,
  DispatchResult,
  HospitalFacility,
} from '../types/goldenhour'

interface Scene3DProps {
  ambulances: AmbulanceUnit[]
  hospitals: HospitalFacility[]
  crashLocation: CoordinatePoint
  locationLabel: string
  dispatch: DispatchResult
  crashDetected: boolean
  vehicleRollover: boolean
  occupantCount: number
  ambulanceProgress: number
  cameraPreset: CameraPreset
  onChangeCameraPreset: (preset: CameraPreset) => void
  onWebGLUnavailable?: () => void
}

interface InspectedEntity {
  kind: 'hospital' | 'ambulance'
  id: string
  title: string
  subtitle: string
  detail: string
  accent: string
}

interface MercatorExtent {
  zoom: number
  xMinTile: number
  xMaxTile: number
  yMinTile: number
  yMaxTile: number
  worldW: number
  worldD: number
  pxLeft: number
  pxTop: number
  pxWidth: number
  pxHeight: number
}

const WORLD_WIDTH = 28

function lngToMercX(lng: number, z: number): number {
  return ((lng + 180) / 360) * 2 ** z * 256
}

function latToMercY(lat: number, z: number): number {
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    2 ** z *
    256
  )
}

function computeMercatorExtent(points: CoordinatePoint[]): MercatorExtent {
  const lats = points.map((p) => p.lat)
  const lngs = points.map((p) => p.lng)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const minLng = Math.min(...lngs)
  const maxLng = Math.max(...lngs)

  let zoom = 13
  for (let z = 14; z >= 11; z--) {
    const spanX = Math.abs(lngToMercX(maxLng, z) - lngToMercX(minLng, z)) / 256
    const spanY = Math.abs(latToMercY(minLat, z) - latToMercY(maxLat, z)) / 256
    if (spanX <= 4.6 && spanY <= 3.8) {
      zoom = z
      break
    }
  }

  const xMinTile = Math.floor(lngToMercX(minLng, zoom) / 256) - 1
  const xMaxTile = Math.floor(lngToMercX(maxLng, zoom) / 256) + 1
  const yMinTile = Math.floor(latToMercY(maxLat, zoom) / 256) - 1
  const yMaxTile = Math.floor(latToMercY(minLat, zoom) / 256) + 1

  const pxLeft = xMinTile * 256
  const pxTop = yMinTile * 256
  const pxWidth = (xMaxTile - xMinTile + 1) * 256
  const pxHeight = (yMaxTile - yMinTile + 1) * 256
  const aspect = pxHeight / Math.max(1, pxWidth)

  return {
    zoom,
    xMinTile,
    xMaxTile,
    yMinTile,
    yMaxTile,
    worldW: WORLD_WIDTH,
    worldD: WORLD_WIDTH * aspect,
    pxLeft,
    pxTop,
    pxWidth,
    pxHeight,
  }
}

function latLngToWorld(
  lat: number,
  lng: number,
  ext: MercatorExtent,
): { x: number; z: number } {
  const px = lngToMercX(lng, ext.zoom) - ext.pxLeft
  const py = latToMercY(lat, ext.zoom) - ext.pxTop
  const nx = px / ext.pxWidth
  const nz = py / ext.pxHeight
  return {
    x: (nx - 0.5) * ext.worldW,
    z: (nz - 0.5) * ext.worldD,
  }
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (mesh.geometry) {
      mesh.geometry.dispose()
    }
    const mat = (mesh as THREE.Mesh | THREE.Sprite).material
    if (mat) {
      const mats = Array.isArray(mat) ? mat : [mat]
      mats.forEach((m) => {
        const tex = (m as THREE.MeshStandardMaterial | THREE.SpriteMaterial).map
        if (tex) tex.dispose()
        m.dispose()
      })
    }
  })
}

function createHelipadTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ece7df'
  ctx.fillRect(0, 0, 256, 256)
  ctx.strokeStyle = accentHex
  ctx.lineWidth = 14
  ctx.beginPath()
  ctx.arc(128, 128, 86, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = '#282828'
  ctx.font = '700 108px DM Sans, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('H', 128, 134)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createSignTexture(
  line1: string,
  line2: string,
  accentHex: string,
  bgHex: string,
  inkHex: string,
  subInkHex: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = bgHex
  ctx.fillRect(0, 0, 512, 128)
  ctx.fillStyle = accentHex
  ctx.fillRect(0, 0, 14, 128)
  ctx.fillStyle = inkHex
  ctx.font = '700 34px DM Sans, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(line1, 32, 46)
  ctx.fillStyle = subInkHex
  ctx.font = '500 26px IBM Plex Mono, monospace'
  ctx.fillText(line2, 32, 90)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.minFilter = THREE.LinearFilter
  return tex
}

function loadStitchedLeafletCanvas(
  ext: MercatorExtent,
  onLoaded: (canvas: HTMLCanvasElement, source: string) => void,
): { cancelled: boolean } {
  const handle = { cancelled: false }
  const cols = ext.xMaxTile - ext.xMinTile + 1
  const rows = ext.yMaxTile - ext.yMinTile + 1
  const canvas = document.createElement('canvas')
  canvas.width = cols * 256
  canvas.height = rows * 256
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#ebe6dc'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#d6cdbe'
  ctx.lineWidth = 2
  for (let gx = 0; gx <= canvas.width; gx += 128) {
    ctx.beginPath()
    ctx.moveTo(gx, 0)
    ctx.lineTo(gx, canvas.height)
    ctx.stroke()
  }
  for (let gy = 0; gy <= canvas.height; gy += 128) {
    ctx.beginPath()
    ctx.moveTo(0, gy)
    ctx.lineTo(canvas.width, gy)
    ctx.stroke()
  }

  let loadedCount = 0
  let totalCount = cols * rows
  const maxTileIdx = 2 ** ext.zoom

  for (let ty = ext.yMinTile; ty <= ext.yMaxTile; ty++) {
    for (let tx = ext.xMinTile; tx <= ext.xMaxTile; tx++) {
      if (ty < 0 || ty >= maxTileIdx) {
        totalCount -= 1
        continue
      }
      const wrappedX = ((tx % maxTileIdx) + maxTileIdx) % maxTileIdx
      const destX = (tx - ext.xMinTile) * 256
      const destY = (ty - ext.yMinTile) * 256
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        if (handle.cancelled) return
        ctx.drawImage(img, destX, destY, 256, 256)
        loadedCount += 1
        if (
          loadedCount === 1 ||
          loadedCount === totalCount ||
          loadedCount % 3 === 0
        ) {
          onLoaded(canvas, 'esri_street')
        }
      }
      img.onerror = () => {
        if (handle.cancelled) return
        const topo = new Image()
        topo.crossOrigin = 'anonymous'
        topo.onload = () => {
          if (handle.cancelled) return
          ctx.drawImage(topo, destX, destY, 256, 256)
          onLoaded(canvas, 'esri_topo')
        }
        topo.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${ext.zoom}/${ty}/${wrappedX}`
      }
      // ArcGIS tile order is {z}/{y}/{x} — matches Leaflet Real Map 1:1 with zero API key
      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${ext.zoom}/${ty}/${wrappedX}`
    }
  }

  return handle
}

function buildAmbulanceMesh(
  stripeColor: string,
  isSelected: boolean,
): { group: THREE.Group; beaconL: THREE.Mesh; beaconR: THREE.Mesh } {
  const group = new THREE.Group()
  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#faf8f4',
    roughness: 0.42,
  })
  const cabGlassMat = new THREE.MeshStandardMaterial({
    color: '#282828',
    roughness: 0.25,
  })
  const stripeMat = new THREE.MeshStandardMaterial({
    color: stripeColor,
    roughness: 0.45,
  })
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#282828',
    roughness: 0.85,
  })

  const box = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.78), bodyMat)
  box.position.set(0, 0.27, -0.1)
  box.castShadow = true
  group.add(box)

  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.32), bodyMat)
  cab.position.set(0, 0.22, 0.42)
  cab.castShadow = true
  group.add(cab)

  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.11, 0.04),
    cabGlassMat,
  )
  windshield.position.set(0, 0.28, 0.57)
  group.add(windshield)

  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.07, 0.76),
    stripeMat,
  )
  stripe.position.set(0, 0.24, -0.1)
  group.add(stripe)

  if (isSelected) {
    const crossMat = new THREE.MeshStandardMaterial({
      color: '#bf3922',
      roughness: 0.5,
    })
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.07), crossMat)
    c1.position.set(0, 0.45, -0.1)
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.24), crossMat)
    c2.position.set(0, 0.45, -0.1)
    group.add(c1, c2)
  }

  const wheelGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.06, 12)
  wheelGeo.rotateZ(Math.PI / 2)
  ;[
    [-0.22, 0.085, 0.35],
    [0.22, 0.085, 0.35],
    [-0.22, 0.085, -0.28],
    [0.22, 0.085, -0.28],
  ].forEach(([x, y, z]) => {
    const w = new THREE.Mesh(wheelGeo, tireMat)
    w.position.set(x, y, z)
    w.castShadow = true
    group.add(w)
  })

  const beaconL = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.06, 0.08),
    new THREE.MeshStandardMaterial({
      color: isSelected ? '#bf3922' : '#7f7a72',
      emissive: isSelected ? '#bf3922' : '#000000',
      emissiveIntensity: isSelected ? 0.9 : 0,
      roughness: 0.25,
    }),
  )
  beaconL.position.set(-0.08, 0.38, 0.39)
  const beaconR = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.06, 0.08),
    new THREE.MeshStandardMaterial({
      color: isSelected ? '#304f6e' : '#7f7a72',
      emissive: isSelected ? '#304f6e' : '#000000',
      emissiveIntensity: isSelected ? 0.7 : 0,
      roughness: 0.25,
    }),
  )
  beaconR.position.set(0.08, 0.38, 0.39)
  group.add(beaconL, beaconR)

  group.scale.setScalar(isSelected ? 1.35 : 1.0)
  return { group, beaconL, beaconR }
}

function buildSedanMesh(color: string): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.45 })
  const glass = new THREE.MeshStandardMaterial({
    color: '#333638',
    roughness: 0.3,
  })
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.88), mat)
  chassis.position.y = 0.12
  chassis.castShadow = true
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.44), mat)
  cabin.position.set(0, 0.26, -0.04)
  cabin.castShadow = true
  const win = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.08, 0.46), glass)
  win.position.set(0, 0.26, -0.04)
  g.add(chassis, cabin, win)
  return g
}

export function Scene3D({
  ambulances,
  hospitals,
  crashLocation,
  locationLabel,
  dispatch,
  crashDetected,
  vehicleRollover,
  occupantCount,
  ambulanceProgress,
  cameraPreset,
  onChangeCameraPreset,
  onWebGLUnavailable,
}: Scene3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null)
  const [inspected, setInspected] = useState<InspectedEntity | null>(null)
  const [webglReady, setWebglReady] = useState(true)
  const [tileSource, setTileSource] = useState<'loading' | 'esri_street' | 'esri_topo'>(
    'loading',
  )

  const stateRef = useRef({
    ambulances,
    hospitals,
    crashLocation,
    dispatch,
    crashDetected,
    vehicleRollover,
    occupantCount,
    ambulanceProgress,
    cameraPreset,
  })
  stateRef.current = {
    ambulances,
    hospitals,
    crashLocation,
    dispatch,
    crashDetected,
    vehicleRollover,
    occupantCount,
    ambulanceProgress,
    cameraPreset,
  }

  const extent = useMemo(() => {
    const pts: CoordinatePoint[] = [
      ...hospitals.map((h) => ({ lat: h.lat, lng: h.lng })),
      ...ambulances.map((a) => ({ lat: a.lat, lng: a.lng })),
      crashLocation,
    ]
    return computeMercatorExtent(pts)
  }, [hospitals, ambulances, crashLocation])

  const extentRef = useRef(extent)
  extentRef.current = extent

  const userOrbitedRef = useRef(false)
  const lastPresetRef = useRef<CameraPreset>(cameraPreset)
  useEffect(() => {
    if (lastPresetRef.current !== cameraPreset) {
      lastPresetRef.current = cameraPreset
      userOrbitedRef.current = false
    }
  }, [cameraPreset])

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      })
    } catch {
      setWebglReady(false)
      onWebGLUnavailable?.()
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(container.clientWidth, container.clientHeight)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.02
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#ebe6dc')
    scene.fog = new THREE.Fog('#ebe6dc', 48, 96)

    const camera = new THREE.PerspectiveCamera(
      36,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.2,
      160,
    )
    camera.position.set(0, 17.5, 21.5)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.maxPolarAngle = Math.PI * 0.46
    controls.minPolarAngle = 0.2
    controls.minDistance = 6.5
    controls.maxDistance = 46
    controls.target.set(0, 0.2, 0)

    const onControlStart = () => {
      userOrbitedRef.current = true
    }
    controls.addEventListener('start', onControlStart)

    scene.add(new THREE.HemisphereLight('#fffdf8', '#cbc0b0', 1.25))
    const sun = new THREE.DirectionalLight('#fff6ea', 1.55)
    sun.position.set(16, 30, 14)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.near = 4
    sun.shadow.camera.far = 80
    sun.shadow.camera.left = -22
    sun.shadow.camera.right = 22
    sun.shadow.camera.top = 22
    sun.shadow.camera.bottom = -22
    sun.shadow.bias = -0.0005
    scene.add(sun)

    const fill = new THREE.DirectionalLight('#dce6ef', 0.45)
    fill.position.set(-18, 12, -14)
    scene.add(fill)

    const studioFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      new THREE.MeshStandardMaterial({ color: '#ebe6dc', roughness: 0.96 }),
    )
    studioFloor.rotation.x = -Math.PI / 2
    studioFloor.position.y = -0.72
    studioFloor.receiveShadow = true
    scene.add(studioFloor)

    const mapBaseGroup = new THREE.Group()
    scene.add(mapBaseGroup)
    let tileHandle: { cancelled: boolean } | null = null
    let mapTexture: THREE.CanvasTexture | null = null
    let lastExtentKey = ''

    const dynamicGroup = new THREE.Group()
    scene.add(dynamicGroup)
    const clickableMeshes: THREE.Object3D[] = []

    const activeAmbRig = buildAmbulanceMesh('#304f6e', true)
    scene.add(activeAmbRig.group)

    const pulseRing1 = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.62, 36),
      new THREE.MeshBasicMaterial({
        color: '#bf3922',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
      }),
    )
    pulseRing1.rotation.x = -Math.PI / 2
    pulseRing1.position.y = 0.08
    scene.add(pulseRing1)

    const pulseRing2 = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.58, 36),
      new THREE.MeshBasicMaterial({
        color: '#bf3922',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
      }),
    )
    pulseRing2.rotation.x = -Math.PI / 2
    pulseRing2.position.y = 0.08
    scene.add(pulseRing2)

    let lastDynamicSig = ''
    let dispatchCurve: THREE.CatmullRomCurve3 | null = null
    let hospitalCurve: THREE.CatmullRomCurve3 | null = null

    const rebuildMapPlinth = (ext: MercatorExtent) => {
      const key = `${ext.zoom}_${ext.xMinTile}_${ext.xMaxTile}_${ext.yMinTile}_${ext.yMaxTile}`
      if (key === lastExtentKey) return
      lastExtentKey = key

      if (tileHandle) tileHandle.cancelled = true
      while (mapBaseGroup.children.length > 0) {
        const child = mapBaseGroup.children[0]
        mapBaseGroup.remove(child)
        disposeObject3D(child)
      }
      if (mapTexture) {
        mapTexture.dispose()
        mapTexture = null
      }

      const plinth = new THREE.Mesh(
        new THREE.BoxGeometry(ext.worldW + 0.5, 0.45, ext.worldD + 0.5),
        new THREE.MeshStandardMaterial({ color: '#d4cab9', roughness: 0.9 }),
      )
      plinth.position.y = -0.26
      plinth.receiveShadow = true
      plinth.castShadow = true
      mapBaseGroup.add(plinth)

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(ext.worldW + 0.65, 0.08, ext.worldD + 0.65),
        new THREE.MeshStandardMaterial({ color: '#3b3733', roughness: 0.78 }),
      )
      trim.position.y = -0.52
      mapBaseGroup.add(trim)

      const mapMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.88,
        metalness: 0.02,
      })
      const mapPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(ext.worldW, ext.worldD),
        mapMat,
      )
      mapPlane.rotation.x = -Math.PI / 2
      mapPlane.position.y = 0.002
      mapPlane.receiveShadow = true
      mapBaseGroup.add(mapPlane)

      setTileSource('loading')
      tileHandle = loadStitchedLeafletCanvas(ext, (canvas, src) => {
        if (!mapTexture) {
          mapTexture = new THREE.CanvasTexture(canvas)
          mapTexture.colorSpace = THREE.SRGBColorSpace
          mapTexture.anisotropy = renderer.capabilities.getMaxAnisotropy()
          mapMat.map = mapTexture
          mapMat.needsUpdate = true
        } else {
          mapTexture.needsUpdate = true
        }
        setTileSource(src === 'esri_topo' ? 'esri_topo' : 'esri_street')
      })
    }

    const rebuildDynamicScene = () => {
      const st = stateRef.current
      const ext = extentRef.current
      rebuildMapPlinth(ext)

      const sig = JSON.stringify({
        ext: `${ext.zoom}_${ext.xMinTile}_${ext.yMinTile}`,
        crash: st.crashLocation,
        det: st.crashDetected,
        roll: st.vehicleRollover,
        occ: st.occupantCount,
        amb: st.dispatch.selected_ambulance.id,
        hosp: st.dispatch.selected_hospital.id,
        hospBeds: st.hospitals.map((h) => [h.id, h.available_trauma_beds]),
        dispLen: st.dispatch.dispatch_route.length,
        hospLen: st.dispatch.hospital_route.length,
      })
      if (sig === lastDynamicSig) return
      lastDynamicSig = sig

      while (dynamicGroup.children.length > 0) {
        const obj = dynamicGroup.children[0]
        dynamicGroup.remove(obj)
        disposeObject3D(obj)
      }
      clickableMeshes.length = 0

      const bypassedIds = new Set(
        st.dispatch.bypassed_hospitals.map((b) => b.facility.id),
      )

      st.hospitals.forEach((h) => {
        const pt = latLngToWorld(h.lat, h.lng, ext)
        const isSelected =
          st.crashDetected && h.id === st.dispatch.selected_hospital.id
        const isFull = h.available_trauma_beds === 0 || bypassedIds.has(h.id)
        const accent = isFull ? '#bf3922' : isSelected ? '#024442' : '#3d5a4b'
        const towerH =
          h.trauma_level === 1 ? 2.15 : h.trauma_level === 2 ? 1.55 : 1.15

        const hGroup = new THREE.Group()
        hGroup.position.set(pt.x, 0, pt.z)
        const entity: InspectedEntity = {
          kind: 'hospital',
          id: h.id,
          title: h.name,
          subtitle: isFull
            ? 'Full right now — 0 free beds'
            : `${h.available_trauma_beds}/${h.total_trauma_beds} free beds ready`,
          detail: isFull
            ? 'Skipped automatically so ambulance does not lose time'
            : `${h.trauma_label} · ${h.neuro_ready ? 'Head & spine ready' : 'General care'}`,
          accent,
        }

        const pad = new THREE.Mesh(
          new THREE.BoxGeometry(1.75, 0.1, 1.55),
          new THREE.MeshStandardMaterial({
            color: isFull ? '#f0d8d4' : isSelected ? '#d4e2dd' : '#e5dfd5',
            roughness: 0.85,
          }),
        )
        pad.position.y = 0.05
        pad.receiveShadow = true
        hGroup.add(pad)

        const tower = new THREE.Mesh(
          new THREE.BoxGeometry(1.25, towerH, 1.05),
          new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55 }),
        )
        tower.position.set(0, 0.1 + towerH / 2, 0)
        tower.castShadow = true
        tower.receiveShadow = true
        hGroup.add(tower)

        const band = new THREE.Mesh(
          new THREE.BoxGeometry(1.29, 0.22, 1.09),
          new THREE.MeshStandardMaterial({ color: accent, roughness: 0.45 }),
        )
        band.position.set(0, 0.1 + towerH - 0.18, 0)
        hGroup.add(band)

        const heli = new THREE.Mesh(
          new THREE.PlaneGeometry(0.76, 0.76),
          new THREE.MeshStandardMaterial({
            map: createHelipadTexture(accent),
            roughness: 0.75,
          }),
        )
        heli.rotation.x = -Math.PI / 2
        heli.position.set(0, 0.1 + towerH + 0.01, 0)
        hGroup.add(heli)

        const shortName = h.name
          .replace(' Trauma Center', '')
          .replace(' Community', '')
        const bedLabel = isFull
          ? '0 beds — Full'
          : `${h.available_trauma_beds}/${h.total_trauma_beds} free`
        const sign = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: createSignTexture(
              shortName,
              bedLabel,
              accent,
              isFull ? '#f7eae7' : isSelected ? '#e6efec' : '#ffffff',
              '#282828',
              accent,
            ),
            depthTest: false,
          }),
        )
        sign.scale.set(3.2, 0.8, 1)
        sign.position.set(0, towerH + 0.9, 0)
        sign.renderOrder = 20
        hGroup.add(sign)

        hGroup.traverse((child) => {
          child.userData.entity = entity
          clickableMeshes.push(child)
        })
        dynamicGroup.add(hGroup)
      })

      st.ambulances.forEach((a) => {
        if (st.crashDetected && a.id === st.dispatch.selected_ambulance.id)
          return
        const pt = latLngToWorld(a.lat, a.lng, ext)
        const rig = buildAmbulanceMesh(
          a.tier === 'ALS' ? '#304f6e' : '#5f7d6c',
          false,
        )
        rig.group.position.set(pt.x, 0.02, pt.z)
        const entity: InspectedEntity = {
          kind: 'ambulance',
          id: a.id,
          title: `${a.callsign} (${a.tier})`,
          subtitle: `Standby at ${a.station}`,
          detail: a.equipment.slice(0, 3).join(' · '),
          accent: '#304f6e',
        }
        rig.group.traverse((child) => {
          child.userData.entity = entity
          clickableMeshes.push(child)
        })
        dynamicGroup.add(rig.group)
      })

      const dispPts = st.dispatch.dispatch_route.map((p) => {
        const w = latLngToWorld(p.lat, p.lng, ext)
        return new THREE.Vector3(w.x, 0.11, w.z)
      })
      const hospPts = st.dispatch.hospital_route.map((p) => {
        const w = latLngToWorld(p.lat, p.lng, ext)
        return new THREE.Vector3(w.x, 0.11, w.z)
      })
      dispatchCurve =
        dispPts.length >= 2 ? new THREE.CatmullRomCurve3(dispPts) : null
      hospitalCurve =
        hospPts.length >= 2 ? new THREE.CatmullRomCurve3(hospPts) : null

      if (st.crashDetected) {
        if (dispatchCurve) {
          const dispTube = new THREE.Mesh(
            new THREE.TubeGeometry(
              dispatchCurve,
              Math.max(24, dispPts.length * 2),
              0.095,
              8,
              false,
            ),
            new THREE.MeshStandardMaterial({
              color: '#304f6e',
              roughness: 0.45,
            }),
          )
          dispTube.castShadow = true
          dynamicGroup.add(dispTube)
        }
        if (hospitalCurve) {
          const hospTube = new THREE.Mesh(
            new THREE.TubeGeometry(
              hospitalCurve,
              Math.max(24, hospPts.length * 2),
              0.095,
              8,
              false,
            ),
            new THREE.MeshStandardMaterial({
              color: '#024442',
              roughness: 0.45,
            }),
          )
          hospTube.castShadow = true
          dynamicGroup.add(hospTube)
        }

        if (st.dispatch.bypass_route && st.dispatch.bypass_route.length >= 2) {
          const bPts = st.dispatch.bypass_route.map((p) => {
            const w = latLngToWorld(p.lat, p.lng, ext)
            return new THREE.Vector3(w.x, 0.09, w.z)
          })
          const bCurve = new THREE.CatmullRomCurve3(bPts)
          const dashGeo = new THREE.BoxGeometry(0.12, 0.06, 0.28)
          const dashMat = new THREE.MeshStandardMaterial({
            color: '#bf3922',
            roughness: 0.55,
          })
          for (let i = 0; i < 18; i++) {
            const t = i / 17
            const p = bCurve.getPoint(t)
            const tang = bCurve.getTangent(t)
            const seg = new THREE.Mesh(dashGeo, dashMat)
            seg.position.copy(p)
            seg.rotation.y = Math.atan2(tang.x, tang.z)
            dynamicGroup.add(seg)
          }
        }

        const cPt = latLngToWorld(st.crashLocation.lat, st.crashLocation.lng, ext)
        const crashGroup = new THREE.Group()
        crashGroup.position.set(cPt.x, 0.02, cPt.z)
        const carA = buildSedanMesh('#bf3922')
        carA.position.set(-0.22, st.vehicleRollover ? 0.2 : 0, 0.04)
        carA.rotation.y = 0.65
        if (st.vehicleRollover) carA.rotation.z = Math.PI * 0.58
        crashGroup.add(carA)
        const carB = buildSedanMesh('#4f4c48')
        carB.position.set(0.32, 0, -0.22)
        carB.rotation.y = -0.55
        crashGroup.add(carB)
        if (st.occupantCount >= 4) {
          const carC = buildSedanMesh('#5f7d6c')
          carC.position.set(0.08, 0, 0.55)
          crashGroup.add(carC)
        }
        dynamicGroup.add(crashGroup)

        pulseRing1.position.set(cPt.x, 0.07, cPt.z)
        pulseRing2.position.set(cPt.x, 0.07, cPt.z)
        pulseRing1.visible = true
        pulseRing2.visible = true
        activeAmbRig.group.visible = true
      } else {
        pulseRing1.visible = false
        pulseRing2.visible = false
        activeAmbRig.group.visible = false
      }
    }

    rebuildDynamicScene()

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downPos = { x: 0, y: 0 }

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY }
    }
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(clickableMeshes, true)
      if (hits.length > 0) {
        const entity = hits[0].object.userData?.entity as
          | InspectedEntity
          | undefined
        if (entity) {
          setInspected(entity)
          return
        }
      }
      setInspected(null)
    }
    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(clickableMeshes, true)
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab'
    }
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)
    renderer.domElement.addEventListener('pointermove', onPointerMove)

    const onResize = () => {
      if (!container) return
      const w = Math.max(1, container.clientWidth)
      const h = Math.max(1, container.clientHeight)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    const ro = new ResizeObserver(onResize)
    ro.observe(container)

    const desiredPos = new THREE.Vector3()
    const desiredTarget = new THREE.Vector3()
    const clock = new THREE.Clock()
    let animId = 0

    const animate = () => {
      animId = requestAnimationFrame(animate)
      const elapsed = clock.getElapsedTime()
      const st = stateRef.current
      const ext = extentRef.current

      rebuildDynamicScene()

      let ambPos = new THREE.Vector3(0, 0.05, 0)
      if (st.crashDetected && dispatchCurve && hospitalCurve) {
        const p = st.ambulanceProgress
        const curve = p <= 1 ? dispatchCurve : hospitalCurve
        const localT = Math.min(1, Math.max(0, p <= 1 ? p : p - 1))
        const pos = curve.getPoint(localT)
        const tang = curve.getTangent(localT)
        ambPos.copy(pos)
        activeAmbRig.group.position.set(pos.x, 0.09, pos.z)
        activeAmbRig.group.rotation.y = Math.atan2(tang.x, tang.z)

        const flash = Math.sin(elapsed * 9) > 0
        ;(
          activeAmbRig.beaconL.material as THREE.MeshStandardMaterial
        ).emissiveIntensity = flash ? 1.4 : 0.15
        ;(
          activeAmbRig.beaconR.material as THREE.MeshStandardMaterial
        ).emissiveIntensity = flash ? 0.15 : 1.4
      }

      if (st.crashDetected) {
        const c1 = (elapsed * 0.65) % 1
        const c2 = (elapsed * 0.65 + 0.5) % 1
        pulseRing1.scale.setScalar(0.65 + c1 * 2.5)
        ;(pulseRing1.material as THREE.MeshBasicMaterial).opacity =
          (1 - c1) * 0.78
        pulseRing2.scale.setScalar(0.65 + c2 * 2.5)
        ;(pulseRing2.material as THREE.MeshBasicMaterial).opacity =
          (1 - c2) * 0.78
      }

      if (!userOrbitedRef.current) {
        const cPt = latLngToWorld(st.crashLocation.lat, st.crashLocation.lng, ext)
        const hPt = latLngToWorld(
          st.dispatch.selected_hospital.lat,
          st.dispatch.selected_hospital.lng,
          ext,
        )
        if (st.cameraPreset === 'overview') {
          desiredPos.set(0, 18.0, 21.5)
          desiredTarget.set(0, 0.2, 0)
        } else if (st.cameraPreset === 'crash') {
          desiredPos.set(cPt.x + 5.2, 5.4, cPt.z + 6.8)
          desiredTarget.set(cPt.x, 0.2, cPt.z)
        } else if (st.cameraPreset === 'follow') {
          desiredPos.set(ambPos.x + 4.8, 5.2, ambPos.z + 6.6)
          desiredTarget.set(ambPos.x, 0.3, ambPos.z)
        } else {
          desiredPos.set(hPt.x + 6.4, 6.2, hPt.z + 8.0)
          desiredTarget.set(hPt.x, 1.0, hPt.z)
        }
        camera.position.lerp(desiredPos, 0.045)
        controls.target.lerp(desiredTarget, 0.055)
      }

      controls.update()
      renderer.render(scene, camera)
    }

    animate()

    return () => {
      cancelAnimationFrame(animId)
      if (tileHandle) tileHandle.cancelled = true
      ro.disconnect()
      controls.removeEventListener('start', onControlStart)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      disposeObject3D(mapBaseGroup)
      disposeObject3D(dynamicGroup)
      disposeObject3D(activeAmbRig.group)
      if (mapTexture) mapTexture.dispose()
      controls.dispose()
      renderer.dispose()
    }
  }, [onWebGLUnavailable])

  const cameraButtons: { id: CameraPreset; label: string }[] = [
    { id: 'overview', label: 'Whole map' },
    { id: 'crash', label: 'See crash' },
    { id: 'follow', label: 'Follow van' },
    { id: 'hospital', label: 'See hospital' },
  ]

  if (!webglReady) return null

  return (
    <div className="relative isolate z-0 h-[500px] w-full overflow-hidden bg-[#ebe6dc] sm:h-[560px] lg:h-[620px]">
      <div
        ref={mountRef}
        className="h-full w-full"
        aria-label={`Interactive 3D view aligned on the exact Leaflet map of ${locationLabel}`}
      />

      <div className="pointer-events-none absolute bottom-5 left-5 right-5 flex flex-wrap items-end justify-between gap-4 sm:right-auto">
        <div className="pointer-events-auto max-w-sm bg-[#ffffff] px-4 py-3 text-[#282828]">
          {inspected ? (
            <>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[14px] font-semibold">
                  {inspected.title}
                </span>
                <button
                  type="button"
                  onClick={() => setInspected(null)}
                  className="text-[12px] text-[#7f7a72] hover:text-[#282828]"
                >
                  Close
                </button>
              </div>
              <div
                className="mt-0.5 text-[12.5px] font-medium"
                style={{ color: inspected.accent }}
              >
                {inspected.subtitle}
              </div>
              <p className="mt-1 text-[12px] text-[#5c5852]">
                {inspected.detail}
              </p>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-[13px] font-medium">
                <span
                  className="inline-block h-2 w-2 rounded-[1px]"
                  style={{
                    backgroundColor: crashDetected ? '#bf3922' : '#024442',
                  }}
                />
                <span>
                  {tileSource === 'esri_street' || tileSource === 'esri_topo'
                    ? '3D view synced to live street map tiles'
                    : 'Loading street map tiles onto 3D plane'}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-[#7f7a72]">
                Drag to turn · Scroll to zoom · Tap any building
              </p>
            </>
          )}
        </div>
      </div>

      <div
        className="absolute bottom-5 right-5 hidden items-center gap-1 bg-[#f4f1ec] p-1 sm:flex"
        role="group"
        aria-label="3D camera angles"
      >
        {cameraButtons.map((btn) => {
          const active = cameraPreset === btn.id
          return (
            <button
              key={btn.id}
              type="button"
              onClick={() => {
                userOrbitedRef.current = false
                onChangeCameraPreset(btn.id)
              }}
              className={`rounded-[2px] px-2.5 py-1.5 text-[12px] font-medium ${
                active
                  ? 'bg-[#282828] text-[#f4f1ec]'
                  : 'text-[#5c5852] hover:text-[#282828]'
              }`}
            >
              {btn.label}
            </button>
          )
        })}
      </div>

      <div className="pointer-events-none absolute left-5 top-5 hidden items-center gap-5 bg-[#ffffff] px-3.5 py-2 text-[12px] text-[#282828] md:flex">
        <span className="flex items-center gap-2">
          <span className="inline-block h-[3px] w-3.5 bg-[#304f6e]" />
          Ambulance route
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-block h-[3px] w-3.5 bg-[#024442]" />
          Open hospital route
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-block h-[2px] w-3.5 border-t-2 border-dashed border-[#bf3922]" />
          Full hospital skipped
        </span>
      </div>
    </div>
  )
}

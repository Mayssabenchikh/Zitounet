import { ContactShadows, Float, OrbitControls, RoundedBox } from '@react-three/drei'
import { Canvas, useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import type { Group } from 'three'

const palette = {
  olive: '#606C38',
  dark: '#283618',
  cream: '#FEFAE0',
  ochre: '#DDA15E',
  clay: '#BC6C25',
  metal: '#b5b7af',
  metalDark: '#7c7d78',
  oliveDark: '#436032',
  plum: '#5f4a73',
  water: '#9cc4d2',
}

type OliveProps = {
  position: [number, number, number]
  color: string
  phase: number
  speed: number
  scale?: number
}

function Olive({ position, color, phase, speed, scale = 1 }: OliveProps) {
  const ref = useRef<Group>(null)

  useFrame(({ clock }) => {
    if (!ref.current) return
    const t = clock.getElapsedTime() * speed + phase
    ref.current.position.x = position[0] + Math.sin(t) * 0.35
    ref.current.position.y = position[1] + Math.sin(t * 2.2 + phase) * 0.08
    ref.current.position.z = position[2] + Math.cos(t * 1.7) * 0.12
    ref.current.rotation.z = Math.sin(t) * 0.8
    ref.current.rotation.x = Math.cos(t * 1.4) * 0.35
  })

  return (
    <group ref={ref} scale={scale}>
      <mesh castShadow>
        <sphereGeometry args={[0.22, 20, 20]} />
        <meshStandardMaterial color={color} roughness={0.92} metalness={0.08} />
      </mesh>
      <mesh position={[0.1, 0.15, 0.02]} scale={[0.72, 0.62, 0.66]} castShadow>
        <sphereGeometry args={[0.2, 16, 16]} />
        <meshStandardMaterial color={color} roughness={0.9} metalness={0.05} />
      </mesh>
      <mesh position={[-0.22, 0.18, 0.05]} rotation={[0, 0, 0.6]} castShadow>
        <capsuleGeometry args={[0.04, 0.36, 3, 8]} />
        <meshStandardMaterial color={palette.oliveDark} roughness={0.85} />
      </mesh>
      <mesh position={[-0.3, 0.32, 0.08]} scale={[0.9, 0.7, 0.2]} rotation={[0.4, 0.1, 0.8]} castShadow>
        <sphereGeometry args={[0.16, 12, 12]} />
        <meshStandardMaterial color={palette.oliveDark} roughness={0.9} />
      </mesh>
    </group>
  )
}

function InputOlives() {
  return (
    <>
      {Array.from({ length: 9 }).map((_, index) => (
        <Olive
          key={`olive-${index}`}
          position={[-4.7 + index * 0.62, 0.5, (index % 2 === 0 ? -0.2 : 0.3)]}
          color={index % 2 === 0 ? '#5c6f3f' : '#734e7c'}
          phase={index * 0.7}
          speed={0.8}
          scale={0.95}
        />
      ))}
    </>
  )
}

function WashingZone() {
  const waterRef = useRef<Group>(null)

  useFrame(({ clock }) => {
    if (!waterRef.current) return
    const t = clock.getElapsedTime() * 1.2
    waterRef.current.position.y = 0.32 + Math.sin(t) * 0.04
  })

  return (
    <group position={[-1.2, 0, 0]}>
      <RoundedBox args={[1.5, 0.8, 1.4]} radius={0.08} position={[0, 0.12, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={palette.metal} metalness={0.7} roughness={0.35} />
      </RoundedBox>
      <mesh position={[0, 0.5, 0]} castShadow>
        <boxGeometry args={[1.2, 0.16, 1.1]} />
        <meshStandardMaterial color={palette.water} transparent opacity={0.65} />
      </mesh>
      <group ref={waterRef}>
        <mesh position={[-0.45, 0.63, 0]} castShadow>
          <cylinderGeometry args={[0.06, 0.06, 0.6, 12]} />
          <meshStandardMaterial color={palette.water} transparent opacity={0.8} />
        </mesh>
        <mesh position={[0.1, 0.63, 0.18]} castShadow>
          <cylinderGeometry args={[0.05, 0.05, 0.5, 12]} />
          <meshStandardMaterial color={palette.water} transparent opacity={0.8} />
        </mesh>
      </group>
      <mesh position={[0.9, 0.2, 0]} castShadow>
        <boxGeometry args={[0.5, 0.48, 0.8]} />
        <meshStandardMaterial color={palette.dark} roughness={0.6} metalness={0.4} />
      </mesh>
    </group>
  )
}

function Crusher() {
  const crusherRef = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (!crusherRef.current) return
    crusherRef.current.rotation.z = Math.sin(clock.getElapsedTime() * 1.8) * 0.3
  })

  return (
    <group position={[1.6, 0, 0]}>
      <RoundedBox args={[1.6, 1, 1.2]} radius={0.08} position={[0, 0.1, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={palette.metalDark} metalness={0.8} roughness={0.28} />
      </RoundedBox>
      <mesh position={[0, 0.72, 0]} castShadow>
        <cylinderGeometry args={[0.42, 0.42, 0.7, 24]} />
        <meshStandardMaterial color={palette.dark} metalness={0.72} roughness={0.35} />
      </mesh>
      <group ref={crusherRef} position={[0, 0.7, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.28, 0.28, 0.9, 24]} />
          <meshStandardMaterial color={palette.ochre} metalness={0.5} roughness={0.4} />
        </mesh>
      </group>
      <mesh position={[0.98, 0.08, 0]} castShadow>
        <boxGeometry args={[0.5, 0.64, 0.8]} />
        <meshStandardMaterial color={palette.oliveDark} metalness={0.25} roughness={0.75} />
      </mesh>
    </group>
  )
}

function MalaxationTank() {
  const stirRef = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (!stirRef.current) return
    stirRef.current.rotation.y = clock.getElapsedTime() * 0.8
  })

  return (
    <group position={[4.1, 0, 0]}>
      <mesh position={[0, 0.4, 0]} castShadow>
        <cylinderGeometry args={[0.95, 0.95, 1.5, 32]} />
        <meshStandardMaterial color={palette.metal} metalness={0.82} roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.84, 0]} castShadow>
        <cylinderGeometry args={[0.88, 0.88, 0.18, 32]} />
        <meshStandardMaterial color={palette.cream} transparent opacity={0.52} />
      </mesh>
      <mesh position={[0, 0.55, 0]} castShadow>
        <cylinderGeometry args={[0.72, 0.72, 0.7, 28]} />
        <meshStandardMaterial color={palette.clay} roughness={0.82} metalness={0.12} />
      </mesh>
      <group ref={stirRef} position={[0, 1.0, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.08, 0.08, 1.1, 12]} />
          <meshStandardMaterial color={palette.dark} metalness={0.9} roughness={0.3} />
        </mesh>
      </group>
    </group>
  )
}

function Extractor() {
  const rotorRef = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (!rotorRef.current) return
    rotorRef.current.rotation.x = clock.getElapsedTime() * 1.1
  })

  return (
    <group position={[7.1, 0, 0]}>
      <mesh position={[0, 0.5, 0]} castShadow>
        <cylinderGeometry args={[0.8, 0.8, 2.1, 30]} />
        <meshStandardMaterial color={palette.metalDark} metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh position={[0.96, 0.5, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.2, 0.2, 1.1, 20]} />
        <meshStandardMaterial color={palette.ochre} metalness={0.7} roughness={0.3} />
      </mesh>
      <group ref={rotorRef} position={[0, 0.5, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.12, 0.12, 1.8, 18]} />
          <meshStandardMaterial color={palette.ochre} metalness={0.85} roughness={0.2} />
        </mesh>
      </group>
      <mesh position={[1.5, 0.92, 0.2]} castShadow>
        <boxGeometry args={[0.44, 0.2, 0.44]} />
        <meshStandardMaterial color={palette.ochre} transparent opacity={0.9} />
      </mesh>
    </group>
  )
}

function OilBottle() {
  const bottleRef = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (!bottleRef.current) return
    const t = clock.getElapsedTime()
    bottleRef.current.position.y = 0.25 + Math.sin(t * 1.4) * 0.08
  })

  return (
    <group position={[9.9, 0.1, 0]} ref={bottleRef}>
      <mesh castShadow>
        <cylinderGeometry args={[0.52, 0.52, 1.4, 22]} />
        <meshStandardMaterial color={palette.cream} transparent opacity={0.18} />
      </mesh>
      <mesh position={[0, -0.16, 0]} castShadow>
        <cylinderGeometry args={[0.4, 0.4, 0.8, 20]} />
        <meshStandardMaterial color={palette.ochre} transparent opacity={0.9} />
      </mesh>
      <mesh position={[0, -0.52, 0]} castShadow>
        <cylinderGeometry args={[0.38, 0.38, 0.12, 18]} />
        <meshStandardMaterial color={palette.dark} metalness={0.5} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.72, 0]} castShadow>
        <cylinderGeometry args={[0.08, 0.08, 0.18, 12]} />
        <meshStandardMaterial color={palette.dark} metalness={0.9} roughness={0.25} />
      </mesh>
    </group>
  )
}

function Conveyor() {
  const beltRef = useRef<Group>(null)

  useFrame(({ clock }) => {
    if (!beltRef.current) return
    beltRef.current.rotation.x = Math.sin(clock.getElapsedTime() * 0.8) * 0.08
  })

  return (
    <group ref={beltRef} position={[-2.7, 0.3, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[5.4, 1.3]} />
        <meshStandardMaterial color={palette.oliveDark} metalness={0.35} roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[5.2, 1.1]} />
        <meshStandardMaterial color={palette.metalDark} roughness={0.78} metalness={0.35} />
      </mesh>
    </group>
  )
}

function OliveMillAssembly() {
  const assemblyRef = useRef<Group>(null)

  useFrame(({ clock }) => {
    if (!assemblyRef.current) return
    assemblyRef.current.rotation.y = -0.35 + Math.sin(clock.getElapsedTime() * 0.5) * 0.08
    assemblyRef.current.position.y = Math.sin(clock.getElapsedTime() * 0.8) * 0.08
  })

  return (
    <group ref={assemblyRef} position={[0, -0.3, 0]}>
      <mesh position={[-5.2, -0.75, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.5, 1.1, 1.3]} />
        <meshStandardMaterial color={palette.oliveDark} metalness={0.25} roughness={0.76} />
      </mesh>
      <mesh position={[-5.2, -0.1, 0]} castShadow>
        <boxGeometry args={[0.8, 0.5, 0.8]} />
        <meshStandardMaterial color={palette.cream} roughness={0.85} />
      </mesh>
      <InputOlives />
      <Conveyor />
      <WashingZone />
      <Crusher />
      <MalaxationTank />
      <Extractor />
      <OilBottle />
      <Float speed={1.2} rotationIntensity={0.18} floatIntensity={0.28}>
        <mesh position={[11.2, 1.25, 0.4]} castShadow>
          <sphereGeometry args={[0.16, 18, 18]} />
          <meshStandardMaterial color={palette.ochre} emissive={palette.ochre} emissiveIntensity={0.22} />
        </mesh>
      </Float>
      <mesh position={[10.1, -0.7, 0.7]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[4.9, 40]} />
        <meshStandardMaterial color={palette.cream} />
      </mesh>
    </group>
  )
}

export function OliveMillExperience() {
  const supportsWebgl = typeof window !== 'undefined' && 'WebGLRenderingContext' in window

  if (!supportsWebgl) {
    return (
      <div className="olive-mill-fallback" aria-label="Première étape : réception des olives, lavage, broyage, extraction et huile d’olive.">
        <div className="fallback-legend">Réception</div>
        <div className="fallback-legend">Lavage</div>
        <div className="fallback-legend">Broyage</div>
        <div className="fallback-legend">Malaxage</div>
        <div className="fallback-legend">Extraction</div>
        <div className="fallback-legend">Huile</div>
      </div>
    )
  }

  return (
    <div className="olive-mill-stage" aria-label="Scène 3D d’une huilerie tunisienne moderne montrant l’évolution des olives vers l’huile d’olive.">
      <Canvas
        camera={{ position: [8.5, 5, 10], fov: 32 }}
        dpr={[1, 1.6]}
        shadows
        gl={{ antialias: true }}
      >
        <color attach="background" args={['#fefae0']} />
        <fog attach="fog" args={['#fefae0', 13, 24]} />
        <ambientLight intensity={1.15} />
        <directionalLight
          castShadow
          position={[7, 9, 5]}
          intensity={2.2}
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
        />
        <pointLight position={[-4, 3, 4]} intensity={0.4} color={palette.ochre} />
        <pointLight position={[8, 3, -3]} intensity={0.55} color={palette.olive} />
        <OliveMillAssembly />
        <ContactShadows position={[0, -1.4, 0]} opacity={0.35} scale={16} blur={2.5} far={6} />
        <OrbitControls enableZoom={false} enablePan={false} minPolarAngle={Math.PI / 2.8} maxPolarAngle={Math.PI / 2.1} minAzimuthAngle={-0.8} maxAzimuthAngle={0.8} />
      </Canvas>
    </div>
  )
}

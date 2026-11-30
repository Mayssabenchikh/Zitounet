import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon, Reveal, scrollToSection } from './Visuals'
import { useAuth } from './Auth'

const MillFinder = lazy(() => import('./MillFinder'))
const FarmerHomeSections = lazy(() => import('./Dashboard').then(module => ({ default: module.FarmerHomeSections })))
const asset = (path: string) => `/assets/${path}`

function HeroLandscape() {
  return <div className="hero-stage" aria-hidden="true">
    <img
      className="hero-generated"
      src={asset('generated/hero-horizon.jpg')}
      width="1920"
      height="1080"
      alt=""
      fetchPriority="high"
    />
    <div className="hero-mesh" />
    <div className="hero-aurora" />
    <div className="hero-orbit hero-orbit-a" />
    <div className="hero-orbit hero-orbit-b" />
    <div className="hero-orbit hero-orbit-c" />
    <span className="hero-slot hero-slot-1" />
    <span className="hero-slot hero-slot-2" />
    <span className="hero-slot hero-slot-3" />
    <img className="hero-orb" src={asset('generated/hero-orb.jpg')} width="220" height="220" alt="" />
    <div className="hero-sparkles">
      <i /><i /><i /><i /><i /><i />
    </div>
  </div>
}

function NearbyMills() {
  const { t } = useTranslation('landing')
  const ref = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (ready || !ref.current) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setReady(true); observer.disconnect() }
    }, { rootMargin: '300px' })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ready])
  return <section className="nearby-section section-shell" id="explorer" aria-labelledby="nearby-title" tabIndex={-1}>
    <div className="section-heading"><div><p className="premium-eyebrow">{t('mapEyebrow')}</p>
      <h2 id="nearby-title">{t('mapTitle')}</h2></div><p>{t('mapIntro')}</p></div>
    <div ref={ref} className="map-mount">
      {ready ? <Suspense fallback={<p className="map-loading" role="status">{t('mapLoading')}</p>}><MillFinder embedded /></Suspense>
        : <p className="map-loading" role="status">{t('mapLoading')}</p>}
    </div>
    <p className="catalogue-note"><Icon name="check" />{t('catalogueNote')}</p>
  </section>
}

export default function HomePage() {
  const { t } = useTranslation(['landing', 'workspace', 'common'])
  const { user } = useAuth()
  const farmer = user?.role === 'agriculteur' && !user.is_administrator
  return <main className="premium-home">
    <section className="cinematic-hero" aria-labelledby="home-title">
      <HeroLandscape />
      <div className="hero-wash" aria-hidden="true" />
      <div className="cinematic-inner">
        <div className="hero-copy"><p className="premium-eyebrow">{t('eyebrow')}</p>
          <h1 id="home-title">{t('titleStart')} <em>{t('titleAccent')}</em></h1>
          <p className="hero-description">{t('workspace:homeIntro')}</p>
          <div className="hero-actions"><Link className="premium-button" to="/huileries"><Icon name="search" />{t('findMill')}</Link>
            <button className="premium-button secondary" type="button" onClick={() => scrollToSection('comment-ca-marche')}><Icon name="play" />{t('howButton')}</button></div>
          <div className="hero-assurances"><span><Icon name="pin" />{t('forTunisia')}</span><span><Icon name="clock" />{t('checkedSlots')}</span></div>
        </div>
        <aside className="hero-panel" aria-hidden="true">
          <div className="hero-panel-card">
            <span className="hero-panel-kicker">{t('eyebrow')}</span>
            <strong>{t('checkedSlots')}</strong>
            <div className="hero-panel-bars" aria-hidden="true">
              <span /><span /><span /><span />
            </div>
            <p>{t('machineCaption')}</p>
          </div>
        </aside>
      </div>
      <div className="hero-baseline"><span>{t('harvestLine')}</span><a href="#explorer" onClick={event => { event.preventDefault(); scrollToSection('explorer') }}><Icon name="arrow" />{t('explore')}</a></div>
    </section>

    {farmer && <Suspense fallback={<p className="farmer-home-loading" role="status">{t('common:loading')}</p>}>
      <FarmerHomeSections />
    </Suspense>}

    <NearbyMills />

    <section className="how-section section-shell" id="comment-ca-marche" aria-labelledby="how-title" tabIndex={-1}>
      <Reveal className="centered-heading"><p className="premium-eyebrow">{t('howEyebrow')}</p><h2 id="how-title">{t('howTitle')}</h2><p>{t('howIntro')}</p></Reveal>
      <div className="steps-grid">{(['find', 'book', 'track'] as const).map((step, index) => <Reveal className="step-card" key={step}>
        <span className="step-number">0{index + 1}</span><img loading="lazy" decoding="async" src={asset(`illustrations/etape-${['localiser', 'reserver', 'suivre'][index]}.webp`)} alt="" width="240" height="180" />
        <h3>{t(`steps.${step}.title`)}</h3><p>{t(`steps.${step}.body`)}</p>
        <span className="step-line" aria-hidden="true" />
      </Reveal>)}</div>
      <img className="how-olives decorative" src={asset('decorations/olives.webp')} alt="" aria-hidden="true" width="130" height="120" loading="lazy" />
    </section>

    <section className="alternatives-section" id="alternatives" aria-labelledby="alternatives-title" tabIndex={-1}>
      <div className="section-shell alternatives-inner"><Reveal className="alternatives-copy"><p className="premium-eyebrow">{t('alternativeEyebrow')}</p>
        <h2 id="alternatives-title">{t('alternativeTitle')}</h2><p>{t('alternativeIntro')}</p>
        <Link className="premium-button golden" to="/huileries">{t('alternativeCta')}<Icon name="arrow" /></Link>
        <p className="alternative-note">{t('alternativeNote')}</p>
      </Reveal><Reveal className="alternative-flow"><span className="flow-caption">{t('flowLabel')}</span>
        <ol>{(['unavailable', 'search', 'compatible', 'slot'] as const).map((step, index) => <li key={step}>
          <span className={`flow-icon flow-${step}`}><Icon name={(['close', 'pin', 'leaf', 'clock'] as const)[index]} /></span>
          <div><h3>{t(`flow.${step}.title`)}</h3><p>{t(`flow.${step}.body`)}</p></div><span className="flow-order">0{index + 1}</span>
        </li>)}</ol>
      </Reveal></div><img className="oil-decoration decorative" src={asset('decorations/goutte-huile.webp')} alt="" width="85" height="130" loading="lazy" aria-hidden="true" />
    </section>

    <section className="heritage-section section-shell" id="a-propos" aria-labelledby="heritage-title" tabIndex={-1}>
      <Reveal className="heritage-visual"><img className="heritage-landscape" src={asset('photos/paysage-oliveraie.webp')} alt={t('landscapeAlt')} width="490" height="320" loading="lazy" decoding="async" />
        <img className="heritage-branch" src={asset('photos/branche-olivier.webp')} alt="" width="190" height="160" loading="lazy" />
        <span className="heritage-stamp"><Icon name="leaf" />{t('heritageStamp')}</span>
      </Reveal><Reveal className="heritage-copy"><p className="premium-eyebrow">{t('heritageEyebrow')}</p><h2 id="heritage-title">{t('heritageTitle')}</h2>
        <p>{t('heritageIntro')}</p><p>{t('heritageBody')}</p><a href="#olive-process" className="editorial-link" onClick={e => { e.preventDefault(); scrollToSection('olive-process') }}>{t('processLink')}<Icon name="arrow" /></a>
      </Reveal>
    </section>

    <section className="process-section section-shell" id="olive-process" aria-labelledby="process-title" tabIndex={-1}>
      <div className="section-heading"><div><p className="premium-eyebrow">{t('workspace:oliveProcessLabel')}</p><h2 id="process-title">{t('workspace:oliveProcessTitle')}</h2></div><p>{t('workspace:oliveProcessIntro')}</p></div>
      <div className="process-composition"><Reveal className="process-photos"><img src={asset('photos/olives-convoyeur.webp')} alt={t('conveyorAlt')} loading="lazy" width="320" height="220" />
        <div><img src={asset('photos/huile-olive-ecoulement.webp')} alt={t('oilAlt')} loading="lazy" width="200" height="160" /><p>{t('processImageNote')}</p></div>
      </Reveal><ol className="process-steps">{['reception', 'washing', 'grinding', 'malaxing', 'extraction', 'oil'].map((step, index) => <li key={step}>
        <span>0{index + 1}</span><div><h3>{t(`workspace:processSteps.${step}.title`)}</h3><p>{t(`workspace:processSteps.${step}.body`)}</p></div>
      </li>)}</ol></div>
    </section>

    <section className="closing-section section-shell"><Icon name="leaf" /><h2>{t('closingTitle')}</h2><p>{t('closingBody')}</p><Link className="premium-button" to="/huileries">{t('findMill')}<Icon name="arrow" /></Link></section>
    <footer className="premium-footer"><div className="section-shell footer-inner"><Link to="/" aria-label="ZitouNet"><img src="/logo-zitounet.png" alt="ZitouNet" width="180" height="60" loading="lazy" /></Link>
      <p>{t('footerLine')}</p><nav aria-label={t('footerNav')}><Link to="/huileries">{t('findMill')}</Link><a href="#comment-ca-marche">{t('howButton')}</a><a href="#a-propos">{t('about')}</a></nav>
      <span className="footer-languages">Français · العربية · English</span></div></footer>
  </main>
}

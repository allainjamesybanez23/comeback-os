import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Bell, BookOpen, CalendarRange, ChevronRight, Dumbbell, Flame, HeartPulse, Home, LockKeyhole, Trophy, Volume2, VolumeX } from 'lucide-react'
import { days, type Exercise } from './data/comebackProgram'
import { activePhase, dateKey, dateLabel, dayFor, deloadText, gateLevel, moduleLabel, plusDays, programSections, recoveryReasons, statsFor, type DayLog, type Module, type SetLog, type State, type Step } from './model'
import { useStore, type Update } from './store'
import { ExerciseDetail, RedFlags, Wordmark } from './components/ui'
import { Sessions } from './components/Sessions'
import { Today } from './components/Today'
import type { Setting } from './components/WorkoutPlayer'
import { RemindersDialog, useReminders } from './components/Reminders'
import { armAudio } from './audio'

const Library = lazy(() => import('./components/Library').then(m => ({ default: m.Library })))
const Progress = lazy(() => import('./components/Progress').then(m => ({ default: m.Progress })))
const CheckInForm = lazy(() => import('./components/Tracking').then(m => ({ default: m.CheckInForm })))
const Program = lazy(() => import('./components/Program').then(m => ({ default: m.Program })))
const WorkoutPlayer = lazy(() => import('./components/WorkoutPlayer').then(m => ({ default: m.WorkoutPlayer })))
const WeeklyReview = lazy(() => import('./components/WeeklyReview').then(m => ({ default: m.WeeklyReview })))

type Route = 'today' | 'workouts' | 'library' | 'progress' | 'checkin' | 'program'
const routes = [
  { id: 'today', label: 'Today', icon: Home },
  { id: 'workouts', label: 'Sessions', icon: Dumbbell },
  { id: 'library', label: 'Exercise library', icon: BookOpen },
  { id: 'progress', label: 'Progress', icon: Trophy },
  { id: 'checkin', label: 'Check-in', icon: HeartPulse },
  { id: 'program', label: 'Program', icon: CalendarRange },
] as const
const subtitles: Record<Route, string> = {
  today: '', workouts: 'Every session, in order. Tap any move for its demo.', library: 'Animated guides for every movement in the plan.',
  progress: 'Weekly goals, streaks, badges and history.', checkin: 'Daily targets, weigh-ins and mobility benchmarks.', program: 'Weekly split, exercise editor, progression and clearance.',
}

export default function App() {
  const { state, update, error } = useStore()
  if (!state) return <main className="boot"><Wordmark/><p role={error ? 'alert' : 'status'}>{error || 'Opening your training plan…'}</p></main>
  return <Workspace state={state} update={update} error={error}/>
}

function useToday() {
  const [today, setToday] = useState(() => dateKey(new Date()))
  useEffect(() => {
    const tick = () => setToday(dateKey(new Date()))
    const interval = window.setInterval(tick, 30000)
    window.addEventListener('focus', tick)
    return () => { clearInterval(interval); window.removeEventListener('focus', tick) }
  }, [])
  return today
}

function Workspace({ state, update, error }: { state: State; update: Update; error: string }) {
  const today = useToday()
  const [route, setRoute] = useState<Route>('today')
  const [planDate, setPlanDate] = useState(today)
  const [module, setModule] = useState<Module>('workout')
  // A session keeps the date it started on, so one that runs past midnight stays on that day's plan and log.
  const [session, setSession] = useState<{ module: Module; key: number; date: string }>()
  const [detail, setDetail] = useState<Exercise>()
  const [red, setRed] = useState(false)
  const [review, setReview] = useState<string>()
  const [remindersOpen, setRemindersOpen] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const playerOpener = useRef<HTMLElement | null>(null)
  const phase = activePhase(state, today)
  const level = gateLevel(state, today)
  const log = state.logs[today] ?? {}
  const reasons = recoveryReasons(state, today)
  const pain = log.pain ?? 0
  const hold = pain >= 3
  const streak = statsFor(state, today).streak
  const current = useRef<Exercise>(null)
  const playerSections = useMemo(() => session ? programSections(state, session.date, session.module, session.date) : [],
    [session?.module, session?.key, state.edits, state.schedule, state.clarity, state.phase, state.weekOverride, state.deload, state.light, state.equipment])

  function go(next: Route) {
    if (next === 'workouts') setPlanDate(today)
    setRoute(next)
    mainRef.current?.scrollTo(0, 0)
  }
  function preview(next: Module, date = today) {
    setModule(next)
    setPlanDate(date)
    setRoute('workouts')
    mainRef.current?.scrollTo(0, 0)
  }
  function start(next: Module) {
    playerOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    armAudio()
    setSession({ module: next, key: Date.now(), date: today })
  }
  function leaveSession() {
    setSession(undefined)
    setRoute('today')
    requestAnimationFrame(() => {
      if (playerOpener.current?.isConnected) playerOpener.current.focus()
      else mainRef.current?.focus()
    })
  }
  function updateLog(date: string, change: (previous: DayLog) => DayLog) {
    update(before => ({ ...before, logs: { ...before.logs, [date]: change(before.logs[date] ?? {}) } }))
  }
  function setPain(value: number, date = today) {
    const item = session ? current.current : null
    if (value >= 3 && pain < 3) { setDetail(undefined); setRed(true) }
    updateLog(date, before => ({ ...before, pain: value, stopped: value >= 3 && item ? [...new Set([...(before.stopped ?? []), item.id])] : before.stopped }))
  }
  function finished(before: DayLog, m: Module): DayLog {
    const easy = days[dayFor(state, today)].level === 'Easy'
    return {
      ...before,
      done: { ...before.done, [m]: true },
      status: m === 'workout' ? (easy ? (before.status === 'full' ? 'full' : 'recovery') : 'full') : before.status === 'full' ? 'full' : 'recovery',
      rehab: before.rehab || m === 'rehab',
      reason: undefined,
    }
  }
  function record(date: string, m: Module, step: Step, data: SetLog, isLast: boolean) {
    current.current = step.item
    updateLog(date, before => {
      const next = { ...before, sets: { ...before.sets, [step.id]: data } }
      return isLast ? finished(next, m) : next
    })
  }
  function addTime(date: string, m: Module, seconds: number) {
    updateLog(date, before => ({ ...before, time: { ...before.time, [m]: (before.time?.[m] ?? 0) + seconds } }))
  }
  function markStarted(date: string, m: Module) {
    updateLog(date, before => before.started?.[m] ? before : { ...before, started: { ...before.started, [m]: Date.now() } })
  }
  function stop(item: Exercise, date = today) {
    updateLog(date, before => ({ ...before, stopped: [...new Set([...(before.stopped ?? []), item.id])] }))
  }
  function setting(key: Setting) {
    const defaults: Record<Setting, boolean> = { audio: true, voice: true, tempo: false, autoflow: true }
    update(before => ({ ...before, [key]: !(before[key] ?? defaults[key]) }))
  }
  function swapForRecovery() {
    const nextHard = Array.from({ length: 8 }, (_, i) => plusDays(today, i)).find(key => days[dayFor(state, key)].level === 'Hard')
    if (nextHard) update(before => ({ ...before, schedule: { ...before.schedule, [nextHard]: 6 } }))
  }

  const reminders = useReminders(state, update, target => {
    if (session) return
    if (target === 'checkin') { go('checkin'); return }
    if (target === 'bed') { go('today'); return }
    if ((state.logs[today]?.pain ?? 0) >= 3) { go('today'); return }
    start(target)
  })
  const fallback = <div className="panel padded muted" role="status">Loading view…</div>
  const dialogs = <>
    {detail && <ExerciseDetail exercise={detail} phase={phase} level={level} log={log} state={state} today={today} close={() => setDetail(undefined)}/>}
    {red && <RedFlags close={() => setRed(false)}/>}
    {remindersOpen && <RemindersDialog state={state} update={update} close={() => setRemindersOpen(false)} test={reminders.test}/>}
    {reminders.toastView}
    {review && <Suspense fallback={null}><WeeklyReview state={state} today={today} start={review} setStart={setReview} close={() => setReview(undefined)}/></Suspense>}
  </>

  if (session) {
    const { module: m, date } = session
    return <>
      <Suspense fallback={<main className="boot"><Wordmark/><p role="status">Starting session…</p></main>}>
        <WorkoutPlayer key={m + session.key} module={m} title={m === 'workout' ? days[dayFor(state, date)].title : moduleLabel[m]}
          sections={playerSections} state={state} today={date} phase={phase} level={gateLevel(state, date)}
          record={(step, data, isLast) => record(date, m, step, data, isLast)}
          complete={() => updateLog(date, before => finished(before, m))}
          addTime={seconds => addTime(date, m, seconds)} markStarted={() => markStarted(date, m)}
          stop={item => stop(item, date)} setPain={value => setPain(value, date)} openFlags={() => setRed(true)} showDetail={setDetail} onSetting={setting}
          onExit={leaveSession} startNext={next => start(next)}/>
      </Suspense>
      {dialogs}
    </>
  }

  const active = routes.find(item => item.id === route)!
  const hasPageH1 = route === 'today' || route === 'workouts'
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <aside className="sidebar">
      <button className="brand-button" aria-label="Comeback OS home" onClick={() => go('today')}><Wordmark/></button>
      <nav aria-label="Main navigation">{routes.map(({ id, label, icon: Icon }) => <button key={id} className={route === id ? 'nav-item active' : 'nav-item'} aria-current={route === id ? 'page' : undefined} onClick={() => go(id)} title={label}><Icon size={19}/><span>{label}</span></button>)}</nav>
      <div className="sidebar-bottom">
        <div className="side-streak" title="Current streak"><Flame size={18}/><strong className="mono">{streak}</strong><span>day streak</span></div>
        <button className="phase-chip" title="View program phases" onClick={() => go('program')}><span className="phase-icon"><LockKeyhole size={15}/></span><span><strong>Phase {phase}</strong><small>{phase ? 'Post-clearance' : 'Pre-clearance'}</small></span><ChevronRight size={15}/></button>
        <div className="offline"><span/> Offline · saved on this PC</div>
      </div>
    </aside>
    <div className="workspace">
      <header className="toolbar">
        <div className="toolbar-title">{hasPageH1 ? <strong>{active.label}</strong> : <h1 className="toolbar-h1">{active.label}</h1>}{subtitles[route] && <span>{subtitles[route]}</span>}</div>
        <div className="toolbar-right">
          <button className="icon-btn" title="Reminders" aria-label="Reminders" onClick={() => setRemindersOpen(true)}><Bell size={18}/>{(state.reminders ?? []).some(r => r.on) && <i className="bell-dot" aria-hidden="true"/>}</button>
          <span className="toolbar-date">{dateLabel(today, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
          <button className="icon-btn" title={state.audio ? 'Mute beeps' : 'Enable beeps'} aria-label={state.audio ? 'Mute beeps' : 'Enable beeps'} aria-pressed={state.audio} onClick={() => { armAudio(); setting('audio') }}>{state.audio ? <Volume2 size={18}/> : <VolumeX size={18}/>}</button>
        </div>
      </header>
      <main className="main" id="main-content" ref={mainRef} tabIndex={-1}>
        {error && <div className="alert" role="alert"><AlertTriangle size={17}/>{error}</div>}
        {(hold || reasons.length > 0) && route !== 'program' && <div className={hold ? 'alert global-flag' : 'notice global-flag'} role="status">
          <AlertTriangle size={21}/><div><strong>{hold ? 'Training stops for today' : 'Recovery flag'}</strong><p>{reasons.join(' · ')}. {hold ? 'Review the surgeon checklist and swap the next hard session for recovery. ' : ''}{deloadText}</p></div>
          {hold ? <button className="button subtle" onClick={() => setRed(true)}>Red flags</button> :
            <button className="button subtle" onClick={() => update(before => ({ ...before, deload: today }))} disabled={state.deload === today}>{state.deload === today ? 'Deload applied' : 'Apply 7-day deload'}</button>}
          <button className="button subtle" onClick={swapForRecovery}>Swap next hard day</button>
        </div>}
        <Suspense fallback={fallback}>
          {route === 'today' && <Today state={state} today={today} phase={phase} start={start} preview={preview} showDetail={setDetail} setPain={setPain} openFlags={() => setRed(true)} openProgress={() => go('progress')} openReview={setReview}/>}
          {route === 'workouts' && <Sessions state={state} today={today} phase={phase} module={module} date={planDate} setModule={setModule} setDate={setPlanDate} start={start} showDetail={setDetail}/>}
          {route === 'library' && <Library state={state} phase={phase} level={level} open={setDetail}/>}
          {route === 'progress' && <Progress state={state} update={update} today={today} openReview={setReview}/>}
          {route === 'checkin' && <CheckInForm state={state} update={update} today={today}/>}
          {route === 'program' && <Program state={state} update={update} today={today} navigate={date => preview('workout', date)}/>}
        </Suspense>
      </main>
    </div>
    {dialogs}
  </div>
}

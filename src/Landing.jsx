import { ArrowRight } from 'lucide-react'
import { AGENTS, BILL } from './agents.js'
import { AGENT_PROFILES } from './plannerConfig.js'

export function Landing({ onStart, loading, access, onAccess, accessValue, onAccessChange, accessError }) {
  const agents = [BILL, ...AGENTS]
  return (
    <main className="landing" aria-label="Знакомство с офисом">
      <div className="landingContent">
        <div className="landingIntro">
          <img className="landingAvatar" src={BILL.image} alt="Билл" width="76" height="71" draggable="false" />
          <h1>Давай знакомиться!</h1>
          <p>Перед началом, познакомься с агентами которые здесь работают</p>
        </div>
        <ul className="landingAgents" aria-label="Команда">
          {agents.map((agent) => <li key={agent.id} className="landingAgent">
            <img src={agent.image} alt="" width="42" height="42" draggable="false" />
            <div><span className="landingAgentName">{agent.name}</span><p>{AGENT_PROFILES[agent.id].intro}</p></div>
          </li>)}
        </ul>
        {access && <form className="landingAccess" onSubmit={(event) => { event.preventDefault(); onAccess() }}>
          <label htmlFor="office-access">Личный код доступа</label>
          <input id="office-access" type="password" autoComplete="current-password" value={accessValue} placeholder="Код из OFFICE_ACCESS_TOKEN" onChange={(event) => onAccessChange(event.target.value)} />
          {accessError && <span role="alert">{accessError}</span>}
        </form>}
      </div>
      <footer className="landingFooter">
        <button type="button" className="landingStart" onClick={access ? onAccess : onStart} disabled={loading || (access && !accessValue.trim())}>
          <span>{loading ? 'Открываю офис…' : access ? 'Открыть офис' : 'Начать работу'}</span><ArrowRight size={19} strokeWidth={2.1} aria-hidden="true" />
        </button>
        <p className="composerCredit">made by @ibartyom</p>
      </footer>
    </main>
  )
}

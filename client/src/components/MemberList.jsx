// Who is in the room. Greyed out = connection dropped (they may be coming back).
export default function MemberList({ members, youId }) {
  return (
    <section>
      <div className="muted">{members.length} in room</div>
      <ul className="members">
        {members.map((m) => (
          <li key={m.id} className={m.connected ? '' : 'offline'}>
            <span>
              {m.name}
              {m.id === youId && ' (you)'}
            </span>
            <span>
              {m.isHost && <span className="tag">host</span>}
              {m.ready && <span className="tag dim" title="Song loaded">ready</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

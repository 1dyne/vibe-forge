"use client";
import { checkSecret, type SecretSlot, type SecretValues } from "../lib/device/secret-slots";

// 올릴 때만 넣는 값(Wi-Fi 이름·비밀번호·기기 열쇠)의 칸.
// 여기 적은 값은 이 브라우저의 메모리에만 있다가 보드에 올리는 순간 펌웨어에 들어간다.
// 서버로 보내지 않고, 저장하지 않고, 대화에도 남기지 않는다. 화면을 닫으면 사라진다.

export function FirmwareSecrets({ slots, values, onChange, disabled }: { slots: SecretSlot[]; values: SecretValues; onChange: (next: SecretValues) => void; disabled?: boolean }) {
  if (!slots.length) return null;
  return <fieldset className="fw-secrets" disabled={disabled} style={{ border: "1px solid var(--line, #d8d2c4)", borderRadius: 8, padding: "10px 12px", margin: "8px 0", display: "grid", gap: 8 }}>
    <legend>올릴 때 넣는 값</legend>
    <p className="muted" style={{ margin: 0 }}>내 브라우저에서 보드로만 가요. 달그락 서버와 AI는 보지 못해요. 대화창에는 적지 마세요.</p>
    {slots.map((slot) => {
      const value = values[slot.id] ?? "";
      const problem = value ? checkSecret(slot, value) : null;
      return <label key={slot.id} style={{ display: "grid", gap: 4 }}>{slot.label}
        <input type={slot.secret ? "password" : "text"} value={value} placeholder={slot.hint} autoComplete="off" spellCheck={false} data-slot={slot.id}
          aria-invalid={!!problem} onChange={(e) => onChange({ ...values, [slot.id]: e.target.value })} />
        {problem && <small role="alert">{problem}</small>}
      </label>;
    })}
    <p className="muted" style={{ margin: 0 }}>비워 두면 그 값 없이 올라가요. 화면을 닫으면 적은 값은 사라져요.</p>
  </fieldset>;
}

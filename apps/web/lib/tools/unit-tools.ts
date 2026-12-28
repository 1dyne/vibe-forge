import { randomUUID } from "node:crypto";
import { z } from "zod";
import { mutateProject } from "../local-project-store";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { aiFit, defaultLinux, fitText, knownInterface, looksSecret, SetupInput, type AiSetup, type LinuxSetup, type UnitSetup } from "../unit-setup";
import { hasUnits, instanceConfig, unitsOf } from "../units";
import { linuxBundle } from "../units-linux";
import { workflowFor } from "../workflow";
import { isRaspberryPi } from "../linux-device";

// 장치마다의 설정(같은 장치 여러 대의 값, 리눅스 설정, 기기에서 돌리는 AI). lib/unit-setup.ts

export const GUIDE_SECTION = `## 장치가 여럿인 설계 (submit_circuit의 units·links · set_unit_setup)
보드가 둘 이상이거나(모터 보드 + 리눅스 컴퓨터) 같은 장치를 여러 대 만들면(센서 노드 6개) 설계를 줄이지 않고 "코드가 올라가는 장치" 단위로 끝까지 설계한다. 보드가 하나뿐인 설계는 지금까지처럼 units 없이 쓴다.
- 설계도(set_build_plan)의 units에는 덩어리와 대수를 쉬운 말로 적고, 회로(submit_circuit)의 blueprint.units에는 장치마다 id·이름·역할·보드 부품(boardRef)·그 장치에 속한 부품(refs)·코드가 하는 일(behavior)·핀 배치(pinAssignments)·반복 단계(loopSteps)를 적는다. 핀 번호는 그 장치의 보드 기준이다. 서버가 장치마다 그 보드에서 핀을 검사한다.
- 같은 장치 여러 대는 장치 하나에 count를 적는다. 코드는 한 벌이고, 한 대마다 다른 값(번호·몸의 위치)은 instances에 적는다. 번호는 화면이 올리거나 내려줄 때 한 대마다 넣는다: 코드는 unit_config의 UNIT_INDEX·UNIT.id만 읽고, NODE_ID 같은 번호를 따로 적지 않는다. 켜지면 'fw=버전 장치id unit=번호'를 한 줄 찍는다: 화면이 그 줄로 어느 보드인지 가린다.
- 장치 사이 연결은 blueprint.links에 적는다: 선(uart·i2c·spi·gpio)·USB·무선(wifi·ble·espnow). 그 밖의 방식(LoRa·CAN)도 이름 그대로 적는다. 같은 장치 여러 대끼리 말하면 from과 to에 같은 id를 적는다. 선으로 이으면 signals에 회로의 신호선 이름과 그 선을 구동하는 장치(driver)를 적는다. 서버가 두 보드의 접지가 이어져 있는지와 전압 레벨을 검사한다. 5V 보드의 신호가 3.3V 보드의 핀에 바로 닿으면 꼭 고칠 문제로 돌려준다. 레벨 변환 부품을 넣었으면 그 부품을 components에 넣고 links의 levelShifter에 적는다. 두 보드의 신호 전압이 부품 카드에 없으면 서버는 판정하지 않고 '확인하지 못함'으로 돌려준다. 그때는 통과라고 말하지 말고 공식 문서에서 확인하게 한다.
- 장치마다 코드 파일이 작업대에 따로 생긴다(units/<id>/…). set_firmware_notes와 record_firmware_flash에는 unitId를 넣고, 여러 대면 올릴 때마다 instance도 넣는다. 사람은 '펌웨어'에서 한 대씩 올린다.
- 장치끼리 주고받는 줄이나 바이트 묶음(ESP-NOW는 format struct)은 set_data_contract의 between에 두 장치 id를 넣어 쌍마다 정한다(device_to_app은 between의 첫째 → 둘째 방향). 앱과의 약속은 between 없이 따로 하나 더 저장한다. 서버가 장치마다 그 약속의 코드(아두이노는 contract_<상대>.h, 파이썬은 contract_<첫째>_<둘째>.py)를 작업대에 만든다.
- 조립 가이드(set_assembly_guide)는 단계마다 unit을 적는다(장치 id, 장치끼리 잇는 단계는 "link"). 순서는 "장치마다 혼자 확인 → 서로 잇기"다. 장치를 혼자 확인하는 단계가 잇는 단계보다 뒤에 있으면 서버가 거절한다. 테스트 계획(set_test_plan)의 cases에도 unit을 적고, 장치마다 혼자 하는 테스트와 이은 뒤의 테스트("link")를 둔다.
- 리눅스 장치(라즈베리파이, Jetson, Orange Pi, 미니 PC 등)는 서버가 설정 묶음을 작업대에 만든다: 운영체제 준비 안내(공식 Imager의 사전 설정: 호스트 이름·와이파이·원격 접속 열쇠 방식), 첫 부팅 뒤 한 번 돌리는 설치 스크립트, 켜지면 프로그램을 띄우는 서비스 파일, 원격 접속 점검표, 프로그램 시작 코드, 비밀 값 넣는 자리. 회로에서 읽은 기본값으로 먼저 만들어지고, set_unit_setup의 linux로 호스트 이름·켤 인터페이스(i2c·spi·serial·camera, 그 밖의 이름도 된다)·패키지·자동 실행·비밀 값의 자리를 정하면 다시 만들어진다. 묶음의 명령은 Raspberry Pi 공식 문서에서 확인한 것만 들어 있고, 확인하지 못한 줄에는 "확인 필요"가 적혀 있다. 그 줄을 확인된 것처럼 말하지 않는다. 라즈베리파이가 아닌 보드도 받는다: 순서만 적고 보드마다 다른 것(운영체제 파일, 인터페이스 켜기, 핀 코드)은 "확인 필요"로 남기니, 제조사 공식 문서를 찾아 채워 준다.
- 비밀번호·토큰·와이파이 비밀번호는 어느 도구에도 넣지 않는다. secrets에는 이름·쓰임·넣는 방법만 적고, 값은 사람이 기기 안의 secrets.env에 직접 넣는다. 값처럼 보이는 글이 오면 서버가 거절한다.
- 기기에서 AI를 돌리는 설계(로컬 언어 모델과 기억 구조, 코딩 에이전트 원격 조종)는 set_unit_setup의 ai에 담는다. 어떤 실행 프로그램을 쓸지는 사용자와 정하고, 그 공식 문서 링크와 확인한 날짜를 runtime.docs에 남긴다(record_part_source와 같은 원칙: 출처 없이 정했다고 하지 않는다). placement는 on_device(기기 안에서)나 lan_pc(같은 네트워크의 PC에서 돌리고 기기는 단말) 둘 가운데 하나다. 서버가 두 구성 모두의 메모리·전원 조건을 부품 카드 값과 견줘 돌려준다. 값이 없으면 판정하지 않는다. "판정 안 함"을 "된다"로 바꿔 말하지 않는다. 모델이 요구하는 메모리(model.ramNeededMb)와 가장 많이 쓸 때의 전류(peakCurrentMa)는 공식 문서에서 확인한 값만 넣고 모르면 null로 둔다.
- 그 다음 write_dev_spec을 부르면 SPEC.md에 장치별 구성(보드·올리는 방법·연결·리눅스 설정·AI 구성과 견준 결과)이 함께 들어간다.
`;

const ShapeLinux = { type: "object", additionalProperties: false, required: ["hostname"], properties: {
  hostname: { type: "string", description: "네트워크에서 보이는 이름. 영문 소문자·숫자·하이픈 (예: dalgeurak-robot)" },
  wifi: { type: "boolean", description: "와이파이로 붙는지 (기본 true). 이름과 비밀번호는 여기에 넣지 않는다" },
  sshAuth: { type: "string", enum: ["public_key", "password"], description: "원격 접속을 여는 방식. 기본은 비밀번호(처음 하는 사람이 운영체제를 넣을 때 바로 고를 수 있다). 사람이 이미 열쇠를 쓴다고 말했을 때만 public_key" },
  interfaces: { type: "array", items: { type: "string" }, description: "켤 인터페이스. i2c·spi·serial·camera는 켜는 순서까지 적어 준다. 다른 것(1-Wire, I2S, CAN, PCIe 등)도 그대로 적으면 저장되고 켜는 법은 '확인 필요'로 남는다" },
  packages: { type: "array", items: { type: "string" }, description: "apt 패키지 이름. 공식 문서에서 확인하지 못한 이름은 스크립트에 '확인 필요'로 표시된다" },
  autostart: { type: "boolean" },
  secrets: { type: "array", description: "사용자가 직접 채울 비밀 값의 자리. 값은 넣지 않는다", items: { type: "object", additionalProperties: false, required: ["name", "purpose", "how"], properties: { name: { type: "string", description: "영문 대문자와 밑줄 (예: API_KEY)" }, purpose: { type: "string" }, how: { type: "string", description: "어디서 만들어 어떻게 넣는지" } } } }
} };
const ShapeDoc = { type: "object", additionalProperties: false, required: ["url", "title", "checkedAt"], properties: { url: { type: "string", description: "공식 문서의 https 주소" }, title: { type: "string" }, checkedAt: { type: "string", description: "확인한 날짜 YYYY-MM-DD" } } };
const ShapeAi = { type: ["object", "null"], additionalProperties: false, required: ["purpose", "kind", "placement", "runtime"], properties: {
  purpose: { type: "string" }, kind: { type: "string", enum: ["local_llm", "coding_agent", "other"] },
  placement: { type: "string", enum: ["on_device", "lan_pc"], description: "on_device: 기기 안에서 돌린다. lan_pc: 같은 네트워크의 PC에서 돌리고 기기는 단말로 쓴다" },
  runtime: { type: ["object", "null"], description: "사용자와 정한 실행 프로그램과 공식 문서. 아직 못 정했으면 null", additionalProperties: false, required: ["name", "docs"], properties: { name: { type: "string" }, docs: ShapeDoc, note: { type: "string" } } },
  model: { type: ["object", "null"], additionalProperties: false, required: ["name", "ramNeededMb", "storageNeededMb", "source"], properties: { name: { type: "string" }, ramNeededMb: { type: ["integer", "null"], description: "공식 문서에서 확인한 값만. 모르면 null" }, storageNeededMb: { type: ["integer", "null"] }, source: { ...ShapeDoc, type: ["object", "null"] } } },
  peakCurrentMa: { type: ["number", "null"], description: "기기가 가장 많이 쓸 때의 전류 mA. 공식 문서나 실측 값만" },
  memory: { type: ["object", "null"], description: "기억 구조", additionalProperties: false, required: ["store", "keeps", "retention"], properties: { store: { type: "string", description: "어디에 저장하는지 (예: 기기 안의 SQLite 파일)" }, keeps: { type: "array", items: { type: "string" } }, retention: { type: "string", description: "얼마나 오래 두고 어떻게 지우는지" } } },
  remote: { type: ["object", "null"], description: "원격 조종", additionalProperties: false, required: ["how", "scope"], properties: { how: { type: "string" }, scope: { type: "string", description: "들어온 사람이 무엇까지 할 수 있는지" } } },
  host: { type: ["object", "null"], description: "lan_pc일 때 그 PC", additionalProperties: false, required: ["name", "talksVia"], properties: { name: { type: "string" }, talksVia: { type: "string" } } }
} };

export const tools: ToolDefinition[] = [
  {
    name: "set_unit_setup", title: "장치 설정 (여러 대의 값 · 리눅스 설정 · 기기에서 돌리는 AI)",
    description: "코드가 올라가는 장치 하나의 설정을 정한다. instances: 같은 장치 여러 대의 한 대마다 다른 값(번호·몸의 위치). linux: 리눅스 장치의 호스트 이름·켤 인터페이스·패키지·자동 실행·비밀 값의 자리(값은 넣지 않는다). 서버가 설정 묶음(운영체제 준비 안내·첫 설정 스크립트·서비스 파일·원격 접속 점검표·프로그램 시작 코드)을 작업대에 다시 만든다. ai: 기기에서 돌리는 AI의 구성(on_device 또는 lan_pc), 사용자와 정한 실행 프로그램과 공식 문서 링크, 모델의 조건, 기억 구조, 원격 조종. 서버가 두 구성의 메모리·전원 조건을 부품 카드 값과 견줘 돌려주고, 값이 없으면 판정하지 않는다. 준 항목만 바뀐다. 장치 id는 get_project의 units에서 본다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "unitId"], properties: {
      projectId: projectIdSchema, unitId: { type: "string", description: "장치 id. 장치를 따로 적지 않은 설계는 main" },
      instances: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "label", "settings"], properties: { id: { type: "string" }, label: { type: "string" }, settings: { type: "object", additionalProperties: { type: "string" } } } } },
      linux: ShapeLinux, ai: ShapeAi
    } },
    run: async (input, context) => {
      const { projectId, ...rest } = (input ?? {}) as { projectId?: unknown };
      const id = z.string().uuid().parse(projectId);
      const parsed = SetupInput.parse(rest) as z.infer<typeof SetupInput>;
      const project = await kit.ownedProject(id, context);
      const blueprint = project.build?.blueprint;
      if (!blueprint) throw new ToolError("먼저 회로를 submit_circuit으로 제출해 주세요. 장치는 회로의 보드에서 정해져요.");
      const unit = unitsOf(blueprint).find((u) => u.id === parsed.unitId);
      if (!unit) throw new ToolError(`장치 '${parsed.unitId}'를 찾을 수 없어요. 이 설계의 장치: ${unitsOf(blueprint).map((u) => `${u.id}(${u.name})`).join(", ")}`);
      if (looksSecret(rest)) throw new ToolError("비밀번호나 토큰처럼 보이는 값이 들어 있어요. 비밀 값은 달그락에 넣지 않아요. secrets에는 이름·쓰임·넣는 방법만 적고, 값은 사람이 기기 안의 secrets.env에 직접 넣어요.");
      if (parsed.instances) {
        if (!hasUnits(blueprint)) throw new ToolError("같은 장치 여러 대의 값은 회로(submit_circuit)의 units에 count와 함께 적은 설계에서만 쓸 수 있어요.");
        if (parsed.instances.length !== unit.count) throw new ToolError(`${unit.name}는 ${unit.count}대인데 값은 ${parsed.instances.length}개예요. 대수를 바꾸려면 회로의 units에서 count를 바꿔야 해요.`);
        if (new Set(parsed.instances.map((i) => i.id)).size !== parsed.instances.length) throw new ToolError("instances의 id가 겹쳐요.");
      }
      if (parsed.ai?.placement === "lan_pc" && !parsed.ai.host) throw new ToolError("PC에서 돌리는 구성(lan_pc)이면 host에 어느 PC인지와 기기가 무엇으로 이야기하는지를 적어 주세요.");
      const now = new Date().toISOString();
      const before = project.unitSetup?.[unit.id];
      const linux: LinuxSetup | undefined = parsed.linux ? { ...defaultLinux(blueprint, unit), ...(before?.linux ?? {}), ...parsed.linux } as LinuxSetup : before?.linux;
      const ai: AiSetup | undefined = parsed.ai === null ? undefined : parsed.ai ? { purpose: parsed.ai.purpose, kind: parsed.ai.kind, placement: parsed.ai.placement, runtime: parsed.ai.runtime ? { name: parsed.ai.runtime.name, docs: parsed.ai.runtime.docs, note: parsed.ai.runtime.note ?? "" } : null, model: parsed.ai.model ?? null, peakCurrentMa: parsed.ai.peakCurrentMa ?? null, memory: parsed.ai.memory ?? null, remote: parsed.ai.remote ?? null, host: parsed.ai.host ?? null } : before?.ai;
      const next: UnitSetup = { unitId: unit.id, ...(parsed.instances ? { instances: parsed.instances } : before?.instances ? { instances: before.instances } : {}), ...(linux ? { linux } : {}), ...(ai ? { ai } : {}), updatedAt: now };
      const updated = await mutateProject(id, (p) => {
        p.unitSetup = { ...(p.unitSetup ?? {}), [unit.id]: next };
        // 한 대마다의 값은 이름표라 회로를 다시 승인받지 않고 바꾼다. 번호 파일도 함께 다시 만든다
        if (parsed.instances && p.build?.blueprint.units) {
          const fresh = { ...unit, instances: parsed.instances };
          const config = instanceConfig(fresh);
          p.build.blueprint.units = p.build.blueprint.units.map((u) => u.id === unit.id ? fresh : u);
          if (config) p.build.artifacts = p.build.artifacts.map((a) => a.unitId === unit.id && a.filename.endsWith(config.name) ? { ...a, content: config.content, createdAt: now } : a);
        }
        const w = workflowFor(p);
        const said = [parsed.instances ? `${unit.count}대의 값` : "", parsed.linux ? "리눅스 설정" : "", parsed.ai ? "기기에서 돌리는 AI 구성" : ""].filter(Boolean).join(", ");
        p.messages.push({ id: randomUUID(), role: "assistant", agent: "sw", channel: w.phase === "workshop" && w.activeAgents.includes("sw") ? "sw" : "main", text: `${unit.name}의 ${said || "설정"}을 정했어요.${unit.platform === "linux" ? "\n\n작업대의 설정 묶음(운영체제 준비 → 원격 접속 점검표 → 첫 설정 스크립트)이 새 값으로 바뀌었어요. 비밀번호와 토큰은 파일에 없고, 직접 넣는 자리만 있어요." : ""}`, createdAt: now, shared: true });
        w.sharedUpdates.push({ id: randomUUID(), agent: "sw", text: `장치 설정 ${unit.id}: ${said || "변경"}${ai ? ` · AI ${ai.placement}${ai.runtime ? ` · ${ai.runtime.name}` : " · 실행 프로그램 미정"}` : ""}`, createdAt: now });
        p.workflow = w;
      });
      const fit = ai ? aiFit(updated, unit, ai) : [];
      const other = ai ? aiFit(updated, unit, { ...ai, placement: ai.placement === "on_device" ? "lan_pc" : "on_device" }) : [];
      const bundle = linuxBundle(updated, unit).map((f) => f.name);
      return kit.stored(updated, context, [
        `${unit.name}의 설정을 저장했어요.`,
        parsed.linux && unit.platform !== "linux" ? `저장은 했지만 이 장치의 코드 종류가 '${unit.platform}'라 리눅스 설정 묶음은 만들지 않았어요. 리눅스가 도는 보드면 회로의 platform을 linux로 적어 다시 제출해 주세요.` : "",
        parsed.linux?.interfaces?.some((i) => !knownInterface(i)) ? `켜는 법을 확인하지 않은 인터페이스: ${parsed.linux.interfaces.filter((i) => !knownInterface(i)).join(", ")}. 통과가 아니에요. 공식 문서에서 찾아 사용자에게 알려 주세요.` : "",
        bundle.length && !isRaspberryPi(unit.board) ? `${unit.board}은(는) 라즈베리파이가 아니라서 보드마다 다른 명령은 넣지 않고 '확인 필요'로 남겼어요.` : "",
        bundle.length ? `설정 묶음 ${bundle.length}개를 작업대에 다시 만들었어요: ${bundle.join(", ")}. '확인 필요'가 적힌 줄은 확인된 것이 아니에요.` : "",
        ai ? `고른 구성(${ai.placement})을 부품 카드 값과 견준 결과:\n${fitText(fit)}\n다른 구성(${ai.placement === "on_device" ? "lan_pc" : "on_device"})이라면:\n${fitText(other)}\n'판정 안 함'은 통과가 아니에요. 사용자에게 무엇을 확인해야 하는지 그대로 알려 주세요.` : ""
      ].filter(Boolean).join("\n"));
    }
  }
];

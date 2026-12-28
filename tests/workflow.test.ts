import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { createProject, getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { workflowFor, transition, intakeMissing } from "../apps/web/lib/workflow";
import type { AgentPlan, BuildResult, LocalProject } from "../apps/web/lib/project-types";
import { signSession } from "../apps/web/lib/session";

// 회로 초안은 대화에서 submit_circuit 도구로 들어온다. 여기서는 승인 흐름만 보려고 같은 모양의 초안을 직접 넣는다.
const draftBuild=():BuildResult=>({
    status:"needs_input", blueprint:{title:"검증 회로",board:"Nano",supplyVoltage:5,components:[{ref:"U1",type:"controller",valueOrModel:"Nano",reason:"제어"}],nets:[],enclosure:{widthMm:80,depthMm:60,heightMm:40,wallMm:3},firmware:{platform:"arduino",behavior:"버튼 알림",pinAssignments:[],loopSteps:[]},assumptions:[],humanChecks:[]},
    checks:[],evaluator:{summary:"실측 필요",hw:{verdict:"unknown",findings:[],requiredMeasurements:["전압을 측정해주세요."]},sw:{verdict:"unknown",findings:[],requiredRuns:["컴파일 결과를 알려주세요."]}},
    artifacts:[{id:"circuit",kind:"circuit",filename:"circuit.md",mimeType:"text/plain",content:"회로",createdAt:new Date().toISOString()}],createdAt:new Date().toISOString()
  });
import { pendingSafety } from "../apps/web/lib/safety";
import { POST as workflowPost } from "../apps/web/app/api/projects/[id]/workflow/route";
import { GET as download } from "../apps/web/app/api/projects/[id]/artifacts/[artifactId]/route";
import { GET as downloadFile } from "../apps/web/app/api/projects/[id]/files/[fileId]/route";

let folder:string;
const plan:AgentPlan={projectName:"테스트 제작",oneLiner:"설계 흐름 검증",reply:"어떤 동작을 만들까요?",slotUpdates:[],tasks:[]};
let cookie="";
const request=(suffix:string,body:unknown)=>new NextRequest("http://localhost:3000/api/projects/test/"+suffix,{method:"POST",headers:{"content-type":"application/json",origin:"http://localhost:3000",cookie},body:JSON.stringify(body)});
const signedGet=()=>new NextRequest("http://localhost:3000",{headers:{cookie}});
async function act(p:LocalProject,input:unknown) {const response=await workflowPost(request("workflow",input),{params:Promise.resolve({id:p.id})});return {status:response.status,...await response.json()} as {status:number;project:LocalProject;error?:string};}
beforeAll(async()=>{folder=await mkdtemp(path.join(tmpdir(),"forge-workflow-test-"));vi.stubEnv("FORGE_TEST_DATA_FILE",path.join(folder,"projects.json"));vi.stubEnv("FORGE_TEST_USERS_FILE",path.join(folder,"users.json"));vi.stubEnv("APP_MODE","mock");vi.stubEnv("SESSION_SECRET","test-secret-for-workflow-routes-0123456789");cookie="dalgeurak_session="+await signSession(Date.now()+3_600_000,"test-secret-for-workflow-routes-0123456789");});
afterAll(async()=>{vi.unstubAllEnvs();await rm(folder,{recursive:true,force:true});});

describe("persisted approval and team workflow",()=>{
  it("blocks premature planning, sequences circuit → CAD → handoff, shares room changes and evidence",async()=>{
    let p=await createProject("웨어러블 로봇 앱",plan,"mock");
    expect(workflowFor(p).phase).toBe("brainstorm");
    // 못 들은 답이 있어도 회로로 갈 수 있다. 무엇이 비었는지는 따로 말해 준다
    expect(transition(workflowFor(p),"plan",false).phase).toBe("circuit");
    expect(intakeMissing(workflowFor(p).profile)).toContain("핵심 동작");
    expect((await act(p,{action:"enter_workshop"})).status).toBe(409);
    p=(await act(p,{action:"profile",profile:{coreBehavior:"버튼을 누르면 LED가 켜져요",tools:[],toolsConfirmed:true,firmwareExperience:"none"}})).project;
    p=(await mutateProject(p.id,x=>{x.workflow=transition(workflowFor(x),"plan",false);x.stage="spec";x.build=draftBuild();}))!;
    expect(p.workflow?.phase).toBe("circuit");
    expect(p.build?.artifacts.some(a=>a.kind==="cad")).toBe(false);
    expect((await act(p,{action:"approve_mockup"})).status).toBe(409);
    p=(await act(p,{action:"approve_circuit"})).project;
    expect(p.workflow?.phase).toBe("mockup");
    const cad=p.build!.artifacts.find(a=>a.kind==="cad")!;
    expect(cad.content).toContain("difference()");
    p=(await act(p,{action:"approve_mockup"})).project;
    expect(p.tasks.some(t=>t.kind==="measure")).toBe(true);
    // 안전 항목이 남아 있으면 사람이 확인한 뒤에야 들어간다
    const waiting=pendingSafety(p).map(i=>i.id);
    if(waiting.length){expect((await act(p,{action:"enter_workshop"})).status).toBe(409);p=(await act(p,{action:"safety_confirm",itemIds:waiting})).project;}
    p=(await act(p,{action:"enter_workshop"})).project;
    expect(p.stage).toBe("workshop");
    expect(workflowFor(p).profile.tools).toEqual([]);
    p=(await act(p,{action:"purchase",ref:"U1",status:"problem",note:"품절이라 대체품 필요"})).project;
    expect(workflowFor(p).purchases.U1).toBe("problem");
    const task=p.tasks.find(t=>t.kind==="measure")!;
    p=(await act(p,{action:"evidence",taskId:task.id,text:"4.9 V 측정"})).project;
    expect(workflowFor(p).evidence[0].text).toBe("4.9 V 측정");
    // 권장하는 일을 사람이 안 할 수 있다. 건너뛰면 지우지 않고 '확인 안 한 자리'로 남긴다.
    const left=p.tasks.find(t=>t.status==="ready")!;
    p=(await act(p,{action:"task_mark",taskId:left.id,mark:"skipped",note:"장비가 없어요"})).project;
    expect(p.tasks.find(t=>t.id===left.id)?.status).toBe("skipped");
    expect(p.tasks.find(t=>t.id===left.id)?.skipNote).toBe("장비가 없어요");
    // 마음이 바뀌면 다시 할 일로 되돌릴 수 있고, 되돌리면 건너뛴 기록도 함께 지워진다.
    p=(await act(p,{action:"task_mark",taskId:left.id,mark:"ready"})).project;
    expect(p.tasks.find(t=>t.id===left.id)?.status).toBe("ready");
    expect(p.tasks.find(t=>t.id===left.id)?.skipNote).toBeUndefined();
    p=(await act(p,{action:"task_mark",taskId:left.id,mark:"checked"})).project;
    expect(p.tasks.find(t=>t.id===left.id)?.status).toBe("checked");
    expect(p.build?.evaluator.hw.verdict).toBe("unknown");
    p=(await act(p,{action:"reopen"})).project;
    expect(p.workflow?.circuitApprovedAt).toBeNull();
    const blocked=await download(signedGet(),{params:Promise.resolve({id:p.id,artifactId:cad.id})});
    expect(blocked.status).toBe(409);
    expect((await getProject(p.id))?.workflow?.phase).toBe("brainstorm");
  });
  it("detects stale writes and keeps every concurrent shared update",async()=>{
    const p=await createProject("부품 상자",plan,"mock");
    await Promise.all([1,2].map(n=>mutateProject(p.id,x=>x.workflow!.sharedUpdates.push({id:String(n),agent:"me",text:"치수 "+n,createdAt:new Date().toISOString()}))));
    const current=(await getProject(p.id))!;
    expect(current.workflow?.sharedUpdates).toHaveLength(2);
    await expect(mutateProject(p.id,x=>{x.name="덮어쓰기";},p.designRevision)).rejects.toThrow("다른 변경");
    expect((await getProject(p.id))?.name).toBe(plan.projectName);
  });
  it("inherits maker tools for new projects but asks each project's core behavior again",async()=>{
    const p=await createProject("다른 프로젝트",plan,"mock");
    expect(p.workflow?.profile.firmwareExperience).toBe("none");
    expect(intakeMissing(p.workflow!.profile)).toEqual(["핵심 동작"]);
  });
  it("requires at least one active specialist before workshop entry",()=>{
    const w=workflowFor({idea:"로봇",build:null});
    expect(()=>transition({...w,phase:"handoff",mockupApprovedAt:"now",activeAgents:[]},"enter_workshop",true)).toThrow("하나 이상");
  });
  it("downloads a saved workspace file with its exact content", async () => {
    const created = await createProject("파일 전달 검사", plan, "mock");
    const content = "difference(){cube([20,20,2]);translate([10,10,-1])cylinder(d=8,h=4);}";
    const saved = (await mutateProject(created.id, project => {
      project.workflow!.phase = "workshop"; project.workflow!.activeAgents = ["me"];
      project.workspaceFiles = [{ id: randomUUID(), agent: "me", filename: "button.scad", content, createdAt: new Date().toISOString() }];
    }))!;
    const file = saved.workspaceFiles![0];
    const result = await downloadFile(signedGet(), { params: Promise.resolve({ id: saved.id, fileId: file.id }) });
    expect(result.headers.get("content-disposition")).toContain("button.scad");
    expect(await result.text()).toBe(content);
    expect(saved.build).toEqual(created.build);
  });
});

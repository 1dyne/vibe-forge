// scripts/bambu-names.mjs가 만든 이름표. 손으로 고치지 않는다.
// 뱀부 스튜디오 프로파일 02.09.00.89에서 이름과 맞는 기종만 옮겼다(온도·속도 같은 설정값은 없다).
// fits의 n번째 글자가 n번째 필라멘트의 꼬리(tails)이다. a=첫째, 점은 그 기종과 노즐에 프리셋이 없다는 뜻.

export type BambuNozzle = { process: string; tails: string[]; fits: string };
export type BambuModel = { name: string; /** 출력할 수 있는 크기 mm */ bed: [number, number, number]; /** 노즐마다의 밀어내는 방식. 둘이면 노즐이 둘이다 */ heads: string[]; nozzles: Record<string, BambuNozzle> };
export const BAMBU_FILAMENTS: string[] = [
  "Generic ABS",
  "Generic ASA",
  "Generic BVOH",
  "Generic EVA",
  "Generic HIPS",
  "Generic PA",
  "Generic PA-CF",
  "Generic PC",
  "Generic PCTG",
  "Generic PE",
  "Generic PE-CF",
  "Generic PETG",
  "Generic PETG HF",
  "Generic PETG-CF",
  "Generic PHA",
  "Generic PLA",
  "Generic PLA High Speed",
  "Generic PLA Silk",
  "Generic PLA-CF",
  "Generic PP",
  "Generic PP-CF",
  "Generic PP-GF",
  "Generic PPA-CF",
  "Generic PPA-GF",
  "Generic PPS",
  "Generic PPS-CF",
  "Generic PVA",
  "Generic TPU",
  "Generic TPU for AMS",
  "Generic TPU(2.85mm)",
  "Bambu ABS",
  "Bambu ABS-GF",
  "Bambu ASA",
  "Bambu ASA-Aero",
  "Bambu ASA-CF",
  "Bambu PA-CF",
  "Bambu PA6-CF",
  "Bambu PA6-GF",
  "Bambu PAHT-CF",
  "Bambu PC",
  "Bambu PC FR",
  "Bambu PET-CF",
  "Bambu PETG Basic",
  "Bambu PETG HF",
  "Bambu PETG Matte",
  "Bambu PETG Translucent",
  "Bambu PETG-CF",
  "Bambu PLA Aero",
  "Bambu PLA Basic",
  "Bambu PLA Dynamic",
  "Bambu PLA Galaxy",
  "Bambu PLA Glow",
  "Bambu PLA Lite",
  "Bambu PLA Marble",
  "Bambu PLA Matte",
  "Bambu PLA Metal",
  "Bambu PLA Palette",
  "Bambu PLA Pure",
  "Bambu PLA Silk",
  "Bambu PLA Silk+",
  "Bambu PLA Sparkle",
  "Bambu PLA Tough",
  "Bambu PLA Tough+",
  "Bambu PLA Translucent",
  "Bambu PLA Wood",
  "Bambu PLA-CF",
  "Bambu PPA-CF",
  "Bambu PPS-CF",
  "Bambu PVA",
  "Bambu Support For PA/PET",
  "Bambu Support For PLA",
  "Bambu Support For PLA/PETG",
  "Bambu Support G",
  "Bambu Support W",
  "Bambu Support for ABS",
  "Bambu TPU 75A(2.85mm)",
  "Bambu TPU 85A",
  "Bambu TPU 90A",
  "Bambu TPU 95A",
  "Bambu TPU 95A HF",
  "Bambu TPU for AMS",
  "Fiberon PA12-CF",
  "Fiberon PA6-CF",
  "Fiberon PA6-GF",
  "Fiberon PA612-CF",
  "Fiberon PET-CF",
  "Fiberon PETG-ESD",
  "Fiberon PETG-rCF",
  "Overture Matte PLA",
  "Overture PLA",
  "PolyLite ABS",
  "PolyLite ASA",
  "PolyLite PETG",
  "PolyLite PLA",
  "PolyTerra PLA",
  "SUNLU PETG",
  "SUNLU PLA Marble",
  "SUNLU PLA Matte",
  "SUNLU PLA+",
  "SUNLU PLA+ 2.0",
  "SUNLU Silk PLA+",
  "SUNLU Wood PLA",
  "eSUN PLA+"
];
export const BAMBU_MODELS: BambuModel[] = [
  { name: "Bambu Lab X1 Carbon", bed: [256,256,250], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL X1C","tails":[""," @BBL X1C"," @BBL X1C 0.4 nozzle"],"fits":"aabbbaaabbbabbbabaabbbbb..aab.bbcbbbbbbbbbbbbbcbbbbbbbbbcbbbbbbbbbb.bbbbbbb..bbbbbbbbbbbbbbbbbbbbbbbbbb"},
    "0.2": {"process":"0.10mm Standard @BBL X1C 0.2 nozzle","tails":[" @0.2 nozzle"," @BBL X1C 0.2 nozzle"],"fits":"aa..b..a...ab..ab.........a...b.b......bb.bbbb..bbbbb.bbbbbb.bbb....b.bb.b..............bbbbbbbb.bbbb.b"},
    "0.6": {"process":"0.30mm Standard @BBL X1C 0.6 nozzle","tails":[""," @BBL X1C"," @BBL X1C 0.6 nozzle"," @BBL X1C 0.8 nozzle"],"fits":"aabbbaaabbbabbbabaabbbbb..aab.cbbbcbcbcccbdcdcbbcccccccccdbccbcdcdc.bbbbbbb.bbbbcbbbbbbbbbbbbbbdbbbbbbb"},
    "0.8": {"process":"0.40mm Standard @BBL X1C 0.8 nozzle","tails":[""," @BBL X1C"," @BBL X1C 0.8 nozzle"," @BBL X1C 0.6 nozzle"],"fits":"aabbbaaabbbabbbabaabbbbb..aab.cbbbdbdbdccbccccbbcccbcbcbccbbbbccccd.bbbbbbb.bbbbbbbbbbbbbbbbbbbcbb.bbbb"}
  } },
  { name: "Bambu Lab X1", bed: [256,256,250], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL X1C","tails":[""," @BBL X1C"," @BBL X1 0.6 nozzle"," @BBL P1P"," @BBL X1C 0.4 nozzle"," @BBL X1"],"fits":"aabbbaaabbbacbbabaabbbbb..aad.bbebbbbbbbbbbbbbeffbbfbfff.bfffffbfbb.bbbbbfb..bffd..b....ffbbbffbfffffff"},
    "0.2": {"process":"0.10mm Standard @BBL X1C 0.2 nozzle","tails":[" @0.2 nozzle"," @BBL X1C 0.2 nozzle"," @BBL X1 0.2 nozzle"],"fits":"aa..b..a...ab..ab.........a...b.c......bb.bbbb..bbbcb.bbbbbb.bbb....b.bb.b..............bbbbbbbb.bbbb.b"},
    "0.6": {"process":"0.30mm Standard @BBL X1 0.6 nozzle","tails":[""," @BBL X1C"," @BBL X1 0.6 nozzle"," @BBL P1P"," @BBL X1C 0.6 nozzle"," @BBL X1C 0.8 nozzle"," @BBL X1"],"fits":"aabbbaaabbbacbbabaabbbbb..aad.bbcbebbbbeebffffbggbbgbggg.fgggggfgfb.bbbbbgb.bbggd..b....ggbbbggfggggggg"},
    "0.8": {"process":"0.40mm Standard @BBL X1 0.8 nozzle","tails":[""," @BBL X1C"," @BBL X1 0.6 nozzle"," @BBL P1P"," @BBL X1C 0.8 nozzle"," @BBL X1C 0.6 nozzle"," @BBL X1"],"fits":"aabbbaaabbbacbbabaabbbbb..aad.ebbbfbbbbeebeeeebggeegeggg.egggggegeb.bbbbbgb.bbggd..b....ggbbbggeggggggg"}
  } },
  { name: "Bambu Lab X1E", bed: [256,256,250], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL X1C","tails":[" @BBL X1E"," @BBL X1C",""," @BBL X1E 0.4 nozzle"," @BBL X1C 0.4 nozzle"],"fits":"aabbbcaabbbcbbbcbccbbbaaaaccb.abdbbaabbaaabbbbebbbbabbbbebbbbbbbbbaabbbbabb..bbab.......bbaabbbbbbbbbbb"},
    "0.2": {"process":"0.10mm Standard @BBL X1C 0.2 nozzle","tails":[" @BBL X1E 0.2 nozzle"," @BBL X1C 0.2 nozzle"," @0.2 nozzle"],"fits":"aa..b..a...cb..cb.........c...a.a......aa.bbbb..bbbab.bbbbbb.bbb....b.bb.b..............bbaabbbb.bbbb.b"},
    "0.6": {"process":"0.30mm Standard @BBL X1C 0.6 nozzle","tails":[" @BBL X1E"," @BBL X1C",""," @BBL X1C 0.6 nozzle"," @BBL X1E 0.6 nozzle"," @BBL X1C 0.8 nozzle"],"fits":"aabbbcaabbbcbbbcbccbbbaaaaccb.ababdaabbeeaffffbbbbbabbbbbfbbbbbfbfaabbbbabb.bbbab.......bbaabbbfbbbbbbb"},
    "0.8": {"process":"0.40mm Standard @BBL X1C 0.8 nozzle","tails":[" @BBL X1E"," @BBL X1C",""," @BBL X1E 0.8 nozzle"," @BBL X1C 0.6 nozzle"," @BBL X1C 0.8 nozzle"],"fits":"aabbbcaabbbcbbbcbccbbbaaaaccb.dbabeaabbddaffffbbfffafbfbffbbbbffffaabbbbabb.bbbab.......bbaabbbfbb.bbbb"}
  } },
  { name: "Bambu Lab P1P", bed: [256,256,250], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL P1P","tails":[" @BBL P1P"," @BBL X1C"," @BBL X1C 0.4 nozzle"," @BBL P1P 0.4 nozzle"],"fits":"aabbbaaabbbaaabaaaabbbbb..aaa.aacaaabaaaaabddbdaaaaaaaaadaaaaaaaaab.aaaaaab..aaaa.......aaaaaaabaaaaaaa"},
    "0.2": {"process":"0.10mm Standard @BBL P1P 0.2 nozzle","tails":[" @BBL P1P 0.2 nozzle"," @BBL X1C 0.2 nozzle"],"fits":"aa..b..a...aa..aa.........a...a.b......aa.bbab..aaaaa.aaaaaa.aaa....a.aa.a..............aaaaaaab.aaaa.a"},
    "0.6": {"process":"0.30mm Standard @BBL P1P 0.6 nozzle","tails":[" @BBL P1P"," @BBL X1C"," @BBL P1P 0.6 nozzle"," @BBL X1C 0.6 nozzle"," @BBL X1C 0.8 nozzle"," @BBL P1P 0.8 nozzle"],"fits":"aabbbaaabbbaaabaaaabbbbb..aaa.cabacadaccaaeecdaacccccccccfaccacfcfd.aaaaaab.aaaac.......aaaaaaaeaaaaaaa"},
    "0.8": {"process":"0.40mm Standard @BBL P1P 0.8 nozzle","tails":[" @BBL P1P"," @BBL X1C"," @BBL X1C 0.4 nozzle"," @BBL P1P 0.6 nozzle"," @BBL X1C 0.6 nozzle"," @BBL X1C 0.8 nozzle"," @BBL P1P 0.8 nozzle"],"fits":"aabbbaaabbbaaabaaaabbbbb..aaa.aacadaeadaaaffdfaaaaaaadaaagaaaaagage.aaaaaab.aaaaa.......aaaaaaafaaaaaaa"}
  } },
  { name: "Bambu Lab P1S", bed: [256,256,250], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL X1C","tails":[""," @BBL X1C"," @BBL P1S"," @BBL P1S 0.4 nozzle"," @BBL X1C 0.4 nozzle"," @BBL P1P 0.4 nozzle"],"fits":"aabbbaacbbbadbbabaabbbbb..aab.dbebbbbbbccbbdfbebdbbbbbdbdbbdbbbbbbb.bbbbbbb..bbcbbbbbbbbbbbbbbbbbbbbbbb"},
    "0.2": {"process":"0.10mm Standard @BBL X1C 0.2 nozzle","tails":[" @0.2 nozzle"," @BBL X1C 0.2 nozzle"," @BBL P1S 0.2 nozzle"," @BBL P1P 0.2 nozzle"],"fits":"aa..b..c...ab..ab.........a...b.b......cc.bbdb..bbbbb.bbbbbb.bbb....b.bb.b..............bbbbbbbb.bbbb.b"},
    "0.6": {"process":"0.30mm Standard @BBL X1C 0.6 nozzle","tails":[""," @BBL X1C"," @BBL P1S"," @BBL P1S 0.6 nozzle"," @BBL X1C 0.6 nozzle"," @BBL X1C 0.8 nozzle"," @BBL P1P 0.6 nozzle"],"fits":"aabbbaacbbbadbbabaabbbbb..aab.dbbbebebeddbffgebbdeeeeededfbdebbfefe.bbbbbbb.bbbcebbbbbbbbbbbbbbfbbbbbbb"},
    "0.8": {"process":"0.40mm Standard @BBL X1C 0.8 nozzle","tails":[""," @BBL X1C"," @BBL P1S"," @BBL X1C 0.8 nozzle"," @BBL X1C 0.6 nozzle"," @BBL P1S 0.8 nozzle"," @BBL P1P 0.6 nozzle"],"fits":"aabbbaacbbbabbbabaabbbbb..aab.dbbbebebeffbddgdbbdddbdbdbddbbbbdddde.bbbbbbb.bbbcbbbbbbbbbbbbbbbdbb.bbbb"}
  } },
  { name: "Bambu Lab A1 mini", bed: [180,180,180], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL A1M","tails":[" @BBL A1M"," @BBL A1M 0.4 nozzle"],"fits":"..aaa...aaaaaaaaaaaa......aaa.............bababaaaaaaaaabaaaaaaaaa..a.aa.a...aaaa.......aa..aaabaaaaaaa"},
    "0.2": {"process":"0.10mm Standard @BBL A1M 0.2 nozzle","tails":[" @BBL A1M 0.2 nozzle"],"fits":"....a......aa..aa.........a...............aaaa..aaaaa.aaaaaa.aaa....a.aa.a..............aa..aaaa.aaaa.a"},
    "0.6": {"process":"0.30mm Standard @BBL A1M 0.6 nozzle","tails":[" @BBL A1M"," @BBL A1M 0.8 nozzle"],"fits":"..aaa...aaaaaaaaaaaa......aaa.............bbbbaaaaaaaaaaabaaaaabab..a.aa.a...aaaa.......aa..aaabaaaaaaa"},
    "0.8": {"process":"0.40mm Standard @BBL A1M 0.8 nozzle","tails":[" @BBL A1M"," @BBL A1M 0.8 nozzle"],"fits":"..aaa...aaaaaaaaaaaa......aaa.............bbbbaaaaaaaaaaabaaaaabab..a.aa.a...aaaa.......aa..aaabaaaaaaa"}
  } },
  { name: "Bambu Lab A1", bed: [256,256,256], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL A1","tails":[" @BBL A1"," @BBL A1 0.4 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaa....aaa.aabaaaaaaaaaaaaabaaaaaaaaabaaaaaaaaa..aaaaaaa..aaaa.......aaaaaaaaaaaaaaa"},
    "0.2": {"process":"0.10mm Standard @BBL A1 0.2 nozzle","tails":[" @BBL A1 0.2 nozzle"],"fits":"aa..a..a...aa..aa.........a...a.a......aa.aaaa..aaaaa.aaaaaa.aaa....a.aa.a..............aaaaaaaa.aaaa.a"},
    "0.6": {"process":"0.30mm Strength @BBL A1 0.6 nozzle","tails":[" @BBL A1"," @BBL A1 0.6 nozzle"," @BBL A1 0.8 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaa....aaa.aababaaaaaaacccccaaaaaaaaaacaaaaacac..aaaaaaa..aaaa.......aaaaaaacaaaaaaa"},
    "0.8": {"process":"0.40mm Standard @BBL A1 0.8 nozzle","tails":[" @BBL A1"," @BBL A1 0.6 nozzle"," @BBL A1 0.8 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaa....aaa.aababaaaaaaacccccaaaaaaaaaacaaaaacac..aaaaaaa..aaaa.......aaaaaaacaaaaaaa"}
  } },
  { name: "Bambu Lab H2D", bed: [350,320,325], heads: ["Direct Drive","Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL H2D","tails":[" @BBL H2D"," @BBL H2D 0.4 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaa.aababaaaabbabbbbbaaaaaaaaaaaaaaaaaabaaaaaaaaa.baabaaaaaaaaaaaaaaa.......a"},
    "0.2": {"process":"0.10mm Standard @BBL H2D 0.2 nozzle","tails":[" @BBL H2D 0.2 nozzle"],"fits":"aa..a..a...aa..aa.............a.a......aa.aaaa..aaa.a.aaaaaa.aaa......aa.a..............aaaaaaa.......a"},
    "0.6": {"process":"0.30mm Standard @BBL H2D 0.6 nozzle","tails":[" @BBL H2D"," @BBL H2D 0.6 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaa.bababababbbabbbbbabaaabababbabaabbabaababbaab.abaabaaaaaaaaaaaaaa.......a"},
    "0.8": {"process":"0.40mm Standard @BBL H2D 0.8 nozzle","tails":[" @BBL H2D"," @BBL H2D 0.8 nozzle"," @BBL H2D 0.6 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaa.babacababbbabbbbbabbbabababbabaabbbbaababbaab.ababbaaaaaaaaaaaaaa.......a"}
  } },
  { name: "Bambu Lab H2D Pro", bed: [350,320,325], heads: ["Direct Drive","Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL H2DP","tails":[" @BBL H2DP"," @BBL H2DP 0.4 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaa.aababaaaabbabbbbbaaaaabaaaaaaaaaaaabaaaaaaaaa.baaba.......aaaaaaa.......a"},
    "0.2": {"process":"0.10mm Standard @BBL H2DP 0.2 nozzle","tails":[" @BBL H2DP 0.2 nozzle"],"fits":"aa..a..a...aa..aa.............a.a......aa.aaaa..aaaaa.aaaaaa.aaa......aa.a..............aaaaaaa.......a"},
    "0.6": {"process":"0.30mm Standard @BBL H2DP 0.6 nozzle","tails":[" @BBL H2DP"," @BBL H2DP 0.6 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaa.bababababbbabbbbbabaaabababbabaabbabaababbaab.abaab.......aaaaaaa.......a"},
    "0.8": {"process":"0.40mm Standard @BBL H2DP 0.8 nozzle","tails":[" @BBL H2DP"," @BBL H2DP 0.8 nozzle"," @BBL H2DP 0.6 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaa.babacababbbabbbbbabbbabababbabaabbbbaababbaab.ababb.......aaaaaaa.......a"}
  } },
  { name: "Bambu Lab H2S", bed: [340,320,340], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL H2S","tails":[" @BBL H2S 0.4 nozzle"," @BBL H2S"],"fits":"aaaaaaabaaabababbbbaaaaaaaabb.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.bbbbb.......bb..bbb.......b"},
    "0.2": {"process":"0.10mm Standard @BBL H2S 0.2 nozzle","tails":[" @BBL H2S 0.2 nozzle"],"fits":"aa..a..a...aa..aa.............a.a......aa.aaaa..aaa.a.aaaaaa.aaa......aa.a..............aa..aaa.......a"},
    "0.6": {"process":"0.30mm Standard @BBL H2S 0.6 nozzle","tails":[" @BBL H2S 0.4 nozzle"," @BBL H2S"," @BBL H2S 0.6 nozzle"],"fits":"aaaaaaabaaabababbbbaaaaaaaabb.cbcbbbcbccbbcccccbcbbbcbcbccbcbbccbcbbcbccbbc.ccbcc.......bb..bbb.......b"},
    "0.8": {"process":"0.40mm Standard @BBL H2S 0.8 nozzle","tails":[" @BBL H2S 0.4 nozzle"," @BBL H2S"," @BBL H2S 0.8 nozzle"],"fits":"aaaaaaabaaabababbbbaaaaaaaabb.cbcbbbcbccbbcccccbcbbbcbcbccbcbbccbcbbcbccbbc.ccbcc.......bb..bbb.......b"}
  } },
  { name: "Bambu Lab P2S", bed: [256,256,256], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL P2S","tails":[" @BBL P2S"," @BBL P2S 0.4 nozzle"],"fits":"aaaaaaaaaaaabaaaaaaaaaaa..aaa.aababaaaabbabbbbbaaaaabaaaabaaaaababa.aaaaaaa..aaaa......................"},
    "0.2": {"process":"0.10mm Standard @BBL P2S 0.2 nozzle","tails":[" @BBL P2S 0.2 nozzle"],"fits":"aa..a..a...aa..aa.........a...a.a.........aaaa..aaaaa.aaaaaa.aaa......aa.a............................."},
    "0.6": {"process":"0.30mm Standard @BBL P2S 0.6 nozzle","tails":[" @BBL P2S"," @BBL P2S 0.6 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaa..aaa.bababababbbabbbbbabaabbabbbbbbbabbbba.babbaab.ababb......................"},
    "0.8": {"process":"0.40mm Standard @BBL P2S 0.8 nozzle","tails":[" @BBL P2S"," @BBL P2S 0.8 nozzle"," @BBL P2S 0.6 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaa..aaa.babacababbbabbbbbabbbbbbbbbbbbbabbbba.babbaab.bbabb......................"}
  } },
  { name: "Bambu Lab H2C", bed: [330,320,325], heads: ["Direct Drive","Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL H2C","tails":[" @BBL H2C 0.4 nozzle"," @BBL H2C"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaa.babaaaaaabaaabaaaabaaaaababbaaaabbaaaaaaaaaaa..aaaa......................"},
    "0.2": {"process":"0.10mm Standard @BBL H2C 0.2 nozzle","tails":[" @BBL H2C 0.2 nozzle"],"fits":"aa..a..a...aa..aa.........a...a.a......aa.aaaa..aaa.a.aaaaaa.aaa......aa.a............................."},
    "0.6": {"process":"0.30mm Standard @BBL H2C 0.6 nozzle","tails":[" @BBL H2C"," @BBL H2C 0.6 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaa.babaaaaaabaaabaaaabaaaaababbaaaabbaaaaaaaaaaa.aaaaa......................"},
    "0.8": {"process":"0.40mm Standard @BBL H2C 0.8 nozzle","tails":[" @BBL H2C"," @BBL H2C 0.8 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaa.babaaababbaabbbbbabaaabababbabaabbabaababbaab.aaabb......................"}
  } },
  { name: "Bambu Lab X2D", bed: [256,256,261], heads: ["Direct Drive","Bowden"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL X2D","tails":[" @BBL X2D 0.4 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaa..aaa.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.aaaaaaa..aaaa......................"},
    "0.2": {"process":"0.10mm Standard @BBL X2D 0.2 nozzle","tails":[" @BBL X2D 0.2 nozzle"],"fits":"aa..a..a...aa..aa.........a...a.a.........aaaa..aaa.a.aaaaaa.aaa......aa.a............................."},
    "0.6": {"process":"0.30mm Standard @BBL X2D 0.6 nozzle","tails":[" @BBL X2D"," @BBL X2D 0.6 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaa..aaa.aaaaaaaaaaaaaaaaaabaaaaaaabbaaaaabaaa.aaaaaaa.aaaaa......................"},
    "0.8": {"process":"0.40mm Standard @BBL X2D 0.8 nozzle","tails":[" @BBL X2D"," @BBL X2D 0.8 nozzle"],"fits":"aaaaaaaaaaaaaaaaaaaaaaaa..aaa.babaaababbbabbbbbabaaabababbabaabbaba.babbaab.bbabb......................"}
  } },
  { name: "Bambu Lab A2L", bed: [330,320,325], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL A2L","tails":[" @BBL A2L"," @BBL A2L 0.4 nozzle"],"fits":"..aaa...aaaaaaaaaaaa......aaa.............babababaabbabababbaabaaa..a.aa.a...aaaa......................"},
    "0.2": {"process":"0.10mm Standard @BBL A2L 0.2 nozzle","tails":[" @BBL A2L 0.2 nozzle"],"fits":"....a......aa..aa.........a...............aaaa..aaa.a.aaaaaa.aaa......aa.a............................."},
    "0.6": {"process":"0.30mm Standard @BBL A2L 0.6 nozzle","tails":[" @BBL A2L"," @BBL A2L 0.6 nozzle"],"fits":"..aaa...aaaaaaaaaaaa......aaa.............bbbbabbbbbbbbbbbbbbabbbb..a.ba.a..bbabb......................"},
    "0.8": {"process":"0.40mm Standard @BBL A2L 0.8 nozzle","tails":[" @BBL A2L"," @BBL A2L 0.8 nozzle"],"fits":"..aaa...aaaaaaaaaaaa......aaa.............bbbbbbbbbbbbbbbbbbbabbbb..a.ba.a..bbabb......................"}
  } },
  { name: "Bambu Lab H3C", bed: [330,320,325], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL H3C","tails":[" @BBL H3C 0.4 nozzle"," @BBL H3C"],"fits":"aaaaaaabaaabababbbbaaaaaaaabbbbbbbb.bbbbbbbbbbbbb.bbbbbbbbbbb.bbbbbbbbbb..bbbb.bb......................"},
    "0.2": {"process":"0.10mm Standard @BBL H3C 0.2 nozzle","tails":[" @BBL H3C 0.2 nozzle"],"fits":"aa..a..a...aa..aa.............a.a......aa.aaaa..a.aaa.aaaaaa..aa......aa..............................."},
    "0.6": {"process":"0.30mm Standard @BBL H3C 0.6 nozzle","tails":[" @BBL H3C 0.4 nozzle"," @BBL H3C"," @BBL H3C 0.6 nozzle"],"fits":"aaaaaaabaaabababbbbaaaaaaaacbccbcbb.bbbcbbcccbbbc.bbbbcbcbbbb.cbbbbbbbbb..bccc.cb......................"},
    "0.8": {"process":"0.40mm Standard @BBL H3C 0.8 nozzle","tails":[" @BBL H3C 0.4 nozzle"," @BBL H3C"," @BBL H3C 0.8 nozzle"," @BBL H3C 0.6 nozzle"],"fits":"aaaaaaabaaabababbbbaaaaaaaacbccbcbb.bbbcbbdcdbbbc.bbbbcbcbbbb.cbbbbbbbbb..bccc.cb......................"}
  } },
  { name: "Bambu Lab P3C", bed: [256,256,260], heads: ["Direct Drive"], nozzles: {
    "0.4": {"process":"0.20mm Standard @BBL P3C","tails":[" @BBL P3C 0.4 nozzle"," @BBL P3C"],"fits":"aaaaaaabaaabababbbbaaaaa..abbabbbbb.bbbbbbbbbbbbb.bbbbbbabbbb.bbbbb.bbbb..bbbb.bb......................"},
    "0.2": {"process":"0.10mm Standard @BBL P3C 0.2 nozzle","tails":[" @BBL P3C 0.2 nozzle"],"fits":"aa..a..a...aa..aa.............a.a......aa.aaaa..a.aaa.aaaaaa..aa......aa..............................."},
    "0.6": {"process":"0.30mm Standard @BBL P3C 0.6 nozzle","tails":[" @BBL P3C 0.4 nozzle"," @BBL P3C"," @BBL P3C 0.6 nozzle"],"fits":"aaaaaaabaaabababbbbaaaaa..acbccbcbb.bbbcbbcccbbbc.bbbbcbcbbbb.cbbbb.bbbb..bccc.cb......................"},
    "0.8": {"process":"0.40mm Standard @BBL P3C 0.8 nozzle","tails":[" @BBL P3C 0.4 nozzle"," @BBL P3C"," @BBL P3C 0.8 nozzle"," @BBL P3C 0.6 nozzle"],"fits":"aaaaaaabaaabababbbbaaaaa..acbccbcbb.bbbcbbdcdbbbc.cbcccccbcbc.cccbb.bbbb..bccc.cb......................"}
  } }
];

/**
 * Полный демонстрационный проект (фаза 10): помещения с нагрузками, сети воздуховодов,
 * подбор вентилятора и сплит-системы, расчёты дымоудаления, подпора, акустики
 * и проверка естественной вентиляции. Все данные — учебный пример на синтетических
 * демо-каталогах; значения требуют сверки и замены на проектные.
 */

import { DEMO_CATALOGS } from "../catalog/demo";
import { calcSystemAcoustics, selectSilencers } from "../core/acoustics";
import { selectFans } from "../core/equipmentSelection";
import { selectSplits, type SplitSelectionInput } from "../core/hvac";
import { calcNaturalVentilation } from "../core/naturalVentilation";
import { calcPressurization } from "../core/pressurization";
import { calcSmoke } from "../core/smoke";
import { saveSelection } from "../domain/catalogService";
import { defaultAcousticInput, saveAcousticsCalc } from "../domain/acousticsService";
import { buildAcousticNetworkSections, defaultRoomFinishArea, defaultRoomFinishRow } from "../domain/acousticsData";
import { calcNetwork, generateNetworkFromSystem } from "../domain/ductNetwork";
import { noisePresetForPurpose } from "../norms/acoustics";
import {
  fanCandidatesFromCatalogs,
  silencerCandidatesFromCatalogs,
  splitCandidatesFromCatalogs,
  type SavedFanSelection,
} from "../domain/equipment";
import { defaultNaturalInput, saveNaturalCalc } from "../domain/naturalService";
import { defaultPressInput, savePressCalc } from "../domain/pressurizationService";
import { addImportedRooms, createFloor, createProject, getProjectData, saveNetwork } from "../domain/projectService";
import { defaultSmokeInput, saveSmokeCalc } from "../domain/smokeService";
import { getPurposeMicroclimate } from "../norms/microclimate";
import { DEMO_ROOMS } from "./demoProject";

const DEMO_SYSTEMS = new Set(["П1", "П2", "В1", "В2"]);

export async function createFullDemoProject(): Promise<string> {
  const projectId = await createProject("Демо-проект: офисное здание (полный)", "Москва");

  // Помещения на двух этажах
  const data0 = await getProjectData(projectId);
  if (!data0) return projectId;
  const firstFloor = data0.floors[0];
  if (firstFloor) {
    await addImportedRooms(firstFloor.id, DEMO_ROOMS.floor1.map((r) => ({ ...r })));
    const second = await createFloor(data0.building.id);
    await addImportedRooms(second, DEMO_ROOMS.floor2.map((r) => ({ ...r })));
  }

  // Сети воздуховодов по системам П1/П2/В1/В2
  const data1 = await getProjectData(projectId);
  if (!data1) return projectId;
  for (const sys of data1.summary.systems) {
    if (!DEMO_SYSTEMS.has(sys.code)) continue;
    const sections = generateNetworkFromSystem(data1.summary, sys.code, sys.kind);
    if (sections.length === 0) continue;
    await saveNetwork({
      id: crypto.randomUUID(),
      projectId,
      systemCode: sys.code,
      systemKind: sys.kind,
      sections,
      equipmentLossPa: 150,
      reservePercent: 10,
      maxMismatchPercent: 10,
      updatedAt: new Date().toISOString(),
    });
  }

  const data2 = await getProjectData(projectId);
  if (!data2) return projectId;

  const supplyNet = data2.networks.find((n) => n.systemCode === "П1" && n.systemKind === "supply");
  const supplyCalculated = supplyNet ? calcNetwork(supplyNet) : null;

  // Подбор вентилятора для системы П1
  let fanNoiseDba = 78;
  if (supplyNet && supplyCalculated) {
    const fans = fanCandidatesFromCatalogs(DEMO_CATALOGS);
    const results = selectFans(fans, {
      requiredFlowM3h: supplyCalculated.totalFlowM3h,
      requiredPressurePa: supplyCalculated.requiredPressurePa,
      systemPressurePa: supplyCalculated.networkLossPa + supplyCalculated.equipmentLossPa,
      motorReserve: 1.15,
    });
    const chosen = results.find((r) => r.ok);
    if (chosen) {
      fanNoiseDba = chosen.fan.noiseDba;
      const payload: SavedFanSelection = {
        kind: "fan",
        systemCode: supplyNet.systemCode,
        requiredFlowM3h: supplyCalculated.totalFlowM3h,
        requiredPressurePa: supplyCalculated.requiredPressurePa,
        systemPressurePa: supplyCalculated.networkLossPa + supplyCalculated.equipmentLossPa,
        optionsNote: "полный демо-проект: без ограничений, запас двигателя 15 %",
        selected: chosen,
        alternatives: results.filter((r) => r.ok && r.fan.id !== chosen.fan.id).slice(0, 5),
      };
      await saveSelection({
        id: `${projectId}:fan:supply:${supplyNet.systemCode}`,
        projectId,
        kind: "fan",
        systemCode: supplyNet.systemCode,
        payloadJson: JSON.stringify(payload),
      });
    }
  }

  // Подбор сплит-системы для помещения 101
  const roomEntry = data2.summary.rooms.find((r) => r.room.number === "101");
  if (roomEntry && roomEntry.loads?.ok && roomEntry.loads.value) {
    const input: SplitSelectionInput = {
      requiredCoolingKw: roomEntry.loads.value.gainTotalW / 1000,
      requiredHeatingKw: roomEntry.loads.value.heatLossW / 1000,
      requireHeating: false,
      marginPercent: 7,
      outdoorTempCoolingC: data2.climate.warm.tC,
      outdoorTempHeatingC: data2.climate.cold.tC,
      roomAreaM2: roomEntry.room.areaM2,
      pipeLengthM: 15,
      heightDiffM: 5,
      multiSplit: false,
    };
    const results = selectSplits(splitCandidatesFromCatalogs(DEMO_CATALOGS), input);
    const chosen = results.find((r) => r.ok);
    if (chosen) {
      await saveSelection({
        id: `${projectId}:split:${roomEntry.room.id}`,
        projectId,
        kind: "split",
        roomId: roomEntry.room.id,
        payloadJson: JSON.stringify({
          kind: "split",
          targetId: roomEntry.room.id,
          targetLabel: `${roomEntry.room.number} · ${roomEntry.room.name}`,
          input,
          selected: chosen,
          alternatives: results.filter((r) => r.ok && r.item.id !== chosen.item.id).slice(0, 5),
        }),
      });
    }
  }

  // Дымоудаление: помещение
  const smokeInput = defaultSmokeInput("room", "ДУ1");
  const smokeCalc = calcSmoke(smokeInput);
  if (smokeCalc.ok && smokeCalc.value) {
    await saveSmokeCalc(projectId, {
      input: smokeInput,
      result: smokeCalc.value,
      selectedFan: null,
      fanAlternatives: [],
    });
  }

  // Подпор воздуха: лестничная клетка
  const pressInput = defaultPressInput("stairwell", "ПД1");
  const pressCalc = calcPressurization(pressInput);
  if (pressCalc.ok && pressCalc.value) {
    await savePressCalc(projectId, {
      input: pressInput,
      result: pressCalc.value,
      selectedFan: null,
      fanAlternatives: [],
    });
  }

  // Акустический расчёт системы П1 с подбором шумоглушителя, отделкой помещения и распространением по сети
  const demoRoomVolume = roomEntry ? roomEntry.room.areaM2 * Math.max(0.1, roomEntry.room.heightM) : 0;
  const acousticsInput = {
    ...defaultAcousticInput("П1", "Приточная система П1 — акустический расчёт"),
    sourceDba: fanNoiseDba,
    roomId: roomEntry?.room.id,
    roomLabel: roomEntry ? `${roomEntry.room.number} · ${roomEntry.room.name}` : undefined,
    roomVolumeM3: demoRoomVolume > 0 ? demoRoomVolume : undefined,
    presetId: roomEntry ? noisePresetForPurpose(roomEntry.room.purpose) : defaultAcousticInput().presetId,
    roomFinishes:
      demoRoomVolume > 0 ? [defaultRoomFinishRow(defaultRoomFinishArea(demoRoomVolume), "mixed")] : undefined,
    networkId: supplyNet?.id,
    networkLabel: supplyNet ? `${supplyNet.systemCode} (приточная)` : undefined,
    networkSections: supplyNet ? buildAcousticNetworkSections(supplyNet, data2.rooms) : undefined,
  };
  const flowForSilencer = supplyCalculated?.totalFlowM3h ?? 1000;
  const silencerResults = selectSilencers(silencerCandidatesFromCatalogs(DEMO_CATALOGS), acousticsInput, {
    flowM3h: flowForSilencer,
    ductEquivalentDiameterMm: acousticsInput.ductEquivalentDiameterMm,
    count: 1,
  });
  const chosenSilencer = silencerResults.find((r) => r.ok) ?? silencerResults[0];
  if (chosenSilencer) {
    const effectiveInput = {
      ...acousticsInput,
      silencerCount: 1,
      silencerReductionDba: chosenSilencer.item.noiseReductionDba ?? 0,
    };
    const calc = calcSystemAcoustics(effectiveInput);
    if (calc.ok && calc.value) {
      await saveAcousticsCalc(projectId, {
        input: effectiveInput,
        result: calc.value,
        selectedSilencer: chosenSilencer,
        silencerAlternatives: silencerResults.filter((r) => r.ok && r.item.id !== chosenSilencer.item.id).slice(0, 5),
        flowM3h: flowForSilencer,
      });
    }
  }

  // Естественная вентиляция помещения 101 (тёплый период)
  if (roomEntry) {
    const mc = getPurposeMicroclimate(roomEntry.room.purpose);
    const naturalInput = {
      ...defaultNaturalInput("ЕВ1", `Естественная вентиляция: ${roomEntry.room.number} · ${roomEntry.room.name}`),
      indoorTempC: mc.tWarmC,
      outdoorTempC: data2.climate.warm.tC,
      windSpeedMs: data2.climate.warm.windMs ?? 3,
      requiredFlowM3h:
        roomEntry.result.ok && roomEntry.result.value
          ? Math.round(roomEntry.result.value.exhaustM3h || roomEntry.result.value.supplyM3h)
          : 1000,
    };
    const naturalCalc = calcNaturalVentilation(naturalInput);
    if (naturalCalc.ok && naturalCalc.value) {
      await saveNaturalCalc(projectId, { input: naturalInput, result: naturalCalc.value });
    }
  }

  return projectId;
}

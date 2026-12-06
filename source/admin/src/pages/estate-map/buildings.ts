// Контуры в системе координат исходного снимка ЖК.
export const mapBuildings = [
  { code: "23F", address: "100/7 к.1", points: "325,251 455,244 462,379 326,380" },
  { code: "24F1", address: "100/7 к.0", points: "455,244 591,244 596,372 462,379" },
  { code: "25G1", address: "100/2 к.0", points: "477,599 738,593 742,723 482,731" },
  { code: "26G1", address: "100/2 к.1", points: "634,903 892,896 897,1028 634,1035" },
  { code: "27G1", address: "100/2 к.2", points: "794,1204 1090,1193 1096,1321 798,1332" },
  { code: "20G1", address: "", points: "986,309 1128,296 1144,507 1001,519" },
  { code: "19E", address: "", points: "1126,262 1264,252 1273,387 1136,398" },
  { code: "18A1", address: "", points: "1264,252 1408,241 1419,377 1273,387" },
  { code: "21C", address: "", points: "1067,582 1208,571 1226,777 1084,790" },
  { code: "22E", address: "", points: "1084,790 1226,777 1244,996 1102,1009" },
  { code: "17D1", address: "", points: "1348,489 1490,479 1504,731 1367,743" },
  { code: "16D", address: "", points: "1367,743 1504,731 1529,981 1388,989" },
  { code: "13F", address: "", points: "1652,393 1793,386 1807,565 1665,577" },
  { code: "14G", address: "", points: "1665,577 1807,565 1823,777 1682,788" },
  { code: "15B1", address: "", points: "1682,788 1823,777 1840,951 1697,962" },
  { code: "12D1", address: "100/13 к.3", points: "1926,512 2068,503 2085,715 1942,727" },
  { code: "11B", address: "100/13 к.2", points: "1942,727 2085,715 2100,929 1962,941" },
  { code: "10F1", address: "100/13 к.1", points: "2091,787 2259,773 2268,914 2100,928" },
  { code: "9D1", address: "100/13 к.0", points: "2352,775 2490,763 2509,977 2360,990" },
  { code: "8A", address: "100/9 к.3", points: "2558,1040 2704,1029 2716,1171 2570,1181" },
  { code: "7E", address: "100/9 к.2", points: "2570,1181 2716,1171 2727,1311 2580,1320" },
  { code: "6E", address: "100/9 к.1", points: "2580,1320 2727,1311 2744,1451 2592,1462" },
  { code: "5A1", address: "100/9 к.0", points: "2592,1462 2744,1451 2758,1593 2602,1604" },
  { code: "4G2", address: "100/4 к.0", points: "2342,1082 2457,1075 2462,1115 2486,1114 2506,1386 2368,1399 2354,1124 2344,1124" },
  { code: "3H", address: "100/4 к.1", points: "2376,1497 2496,1488 2501,1531 2520,1530 2538,1807 2402,1815 2389,1540 2378,1540" },
  { code: "2K", address: "", points: "2402,1815 2538,1807 2540,1917 2413,1929" },
  { code: "1G1", address: "100/4 к.3", points: "2574,1782 2804,1760 2828,1782 2858,1905 2601,1926" },
  { code: "32A", address: "", points: "1213,1256 1430,1238 1440,1381 1223,1397" },
  { code: "33A1", address: "", points: "1430,1238 1640,1220 1651,1361 1440,1381" },
  { code: "34B", address: "", points: "1719,1210 1864,1200 1877,1407 1733,1419" },
  { code: "35C", address: "", points: "1733,1419 1877,1407 1893,1632 1749,1644" },
  { code: "36A1", address: "", points: "1749,1644 1893,1632 1913,1849 1771,1862" },
  { code: "31A", address: "", points: "1429,1453 1571,1442 1585,1610 1441,1621" },
  { code: "30A1", address: "", points: "1441,1621 1585,1610 1598,1768 1456,1784" },
  { code: "28D1", address: "", points: "1169,1475 1314,1462 1335,1681 1186,1696" },
  { code: "29D", address: "", points: "1186,1696 1335,1681 1350,1889 1202,1907" },
];
export type MapBuilding = typeof mapBuildings[number];

function buildingKey(value: unknown) {
  const text = String(value ?? "").trim().toUpperCase();
  const address = text.match(/^(?:ДОМ\s*|Д\.\s*)?(\d+\/\d+)(?:\s*[,–-]?\s*(?:(?:КОРПУС|КОРП\.?|К\.?)\s*[-–]?\s*(\d+)|(\d+)\s*КОРПУС))?$/u);
  return address ? address[1] + ":" + (address[2] ?? address[3] ?? "0") : text;
}

// Используем только однозначное совпадение среди зданий, доступных по API.
export function resolveMapBuilding(corpus: MapBuilding | undefined, buildings: Record<string, unknown>[]) {
  if (!corpus) return undefined;
  const keys = [corpus.code];
  if (corpus.address) keys.push(buildingKey(corpus.address));
  const matches = buildings.filter(row => [row.code, row.name].some(value => keys.includes(buildingKey(value))));
  return matches.length === 1 ? String(matches[0]!.id) : undefined;
}

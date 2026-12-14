// Güneşin konumu ve gece/gündüz sınırı. Astronomi yıllıklarındaki düşük hassasiyetli
// formül kullanılır (1950-2050 arası yaklaşık 0,01° doğruluk). Atmosferdeki kırılma hesaba
// katılmaz; çizgi, güneş merkezinin ufukta olduğu yerleri gösterir.
import { geoCircle } from "d3-geo";

const RAD = Math.PI / 180;
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const wrap180 = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

// Güneşin tam tepede olduğu nokta: [boylam, enlem] (derece).
export function subsolarPoint(timeMs) {
  const days = (timeMs - J2000_MS) / 86400000;
  const meanLongitude = 280.46 + 0.9856474 * days;
  const meanAnomaly = (357.528 + 0.9856003 * days) * RAD;
  const eclipticLongitude =
    (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * days) * RAD;
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude)) / RAD;
  const rightAscension =
    Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLongitude), Math.cos(eclipticLongitude)) / RAD;
  const greenwichSiderealAngle = 280.46061837 + 360.98564736629 * days;
  return [wrap180(rightAscension - greenwichSiderealAngle), declination];
}

// Bir noktada güneş yüksekliğinin sinüsü: sıfırdan büyükse gündüz.
export function sunHeight(timeMs, lon, lat) {
  const [sunLon, sunLat] = subsolarPoint(timeMs);
  return (
    Math.sin(lat * RAD) * Math.sin(sunLat * RAD) +
    Math.cos(lat * RAD) * Math.cos(sunLat * RAD) * Math.cos((lon - sunLon) * RAD)
  );
}

// Gece yarıküresi: güneşin tam karşısındaki noktanın çevresindeki 90°'lik daire.
const circle = geoCircle().radius(90).precision(1);
export function nightPolygon(timeMs) {
  const [sunLon, sunLat] = subsolarPoint(timeMs);
  return circle.center([wrap180(sunLon + 180), -sunLat])();
}

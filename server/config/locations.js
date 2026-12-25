// UIT-only location configuration. Replace the placeholder building/area names
// with verified UIT University locations when the university publishes them.
export const UIT_LOCATIONS = Object.freeze({
  university: 'UIT University',
  campuses: [{ name: 'UIT University', buildings: [{ name: 'VERIFIED_BUILDING_NAME', areas: ['VERIFIED_AREA_NAME'] }] }]
});

export function isValidUITLocation(location = {}) {
  if (location.campus !== UIT_LOCATIONS.university) return false;
  const campus = UIT_LOCATIONS.campuses.find(c => c.name === location.campus);
  return Boolean(campus?.buildings.some(b => b.name === location.building && b.areas.includes(location.area)));
}

export function assertUITLocation(location) {
  if (!isValidUITLocation(location)) throw new Error('Location must be a configured UIT University campus, building, and area');
  return location;
}

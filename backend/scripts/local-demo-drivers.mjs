// Local development only (D-151): demo drivers placed at the demo distributors' pickup points, so orders across
// the covered regions can be matched or assigned by an admin. Used by seed-local-demo-accounts.mjs (accounts)
// and seed-local-commerce.mjs (vehicle profiles and availability). Platform-managed: any distributor may use them.
// Vehicle sizes follow src/logistics/scoring.mjs: motorcycle ≤ 6 load units, tricycle ≤ 40, van ≤ 200, truck above.
export const regionalDemoDrivers = [
  { email: "driver.enugu2.demo@example.test", name: "Demo Driver Enugu 2", vehicleType: "van", plate: "DEM0002", capacityUnits: 200,
    serviceStates: ["Enugu", "Anambra"], lat: 6.4584, lng: 7.5464, online: true },
  { email: "driver.enugu3.demo@example.test", name: "Demo Driver Enugu 3", vehicleType: "tricycle", plate: "DEM0003", capacityUnits: 40,
    serviceStates: ["Enugu"], lat: 6.44, lng: 7.49, online: false },
  { email: "driver.lagos.demo@example.test", name: "Demo Driver Lagos", vehicleType: "van", plate: "DEM0004", capacityUnits: 200,
    serviceStates: ["Lagos", "Ogun"], lat: 6.6018, lng: 3.3515, online: true },
  { email: "driver.lagos2.demo@example.test", name: "Demo Rider Lagos", vehicleType: "motorcycle", plate: "DEM0005", capacityUnits: 6,
    serviceStates: ["Lagos"], lat: 6.59, lng: 3.34, online: true },
  { email: "driver.abuja.demo@example.test", name: "Demo Driver Abuja", vehicleType: "van", plate: "DEM0006", capacityUnits: 200,
    serviceStates: ["FCT", "Nasarawa", "Niger"], lat: 9.0365, lng: 7.489, online: true },
  { email: "driver.rivers.demo@example.test", name: "Demo Driver Port Harcourt", vehicleType: "van", plate: "DEM0007", capacityUnits: 200,
    serviceStates: ["Rivers", "Bayelsa", "Imo", "Abia"], lat: 4.8156, lng: 7.0498, online: true },
  { email: "driver.kano.demo@example.test", name: "Demo Driver Kano", vehicleType: "truck", plate: "DEM0008", capacityUnits: 400,
    serviceStates: ["Kano", "Kaduna", "Katsina", "Jigawa"], lat: 12.0022, lng: 8.592, online: true },
];

// Local development only (D-150): regional demo distributors, so checkout works across most of Nigeria.
// Used by seed-local-demo-accounts.mjs (accounts) and seed-local-commerce.mjs (profiles and stock).
// State names are the canonical ones in src/nigerian-states.mjs. Left uncovered on purpose, to show the
// "call support" path at checkout: Adamawa, Borno, Ebonyi, Gombe, Taraba and Yobe.
export const regionalDemoDistributors = [
  {
    email: "distributor.lagos.demo@example.test", company: "Demo Lagos Water Supply", city: "Ikeja", state: "Lagos",
    pickupAddress: "2 Demo Test Street, Ikeja", pickupLat: 6.6018, pickupLng: 3.3515,
    coverageStates: ["Lagos", "Ogun", "Oyo", "Osun", "Ondo", "Ekiti"],
  },
  {
    email: "distributor.abuja.demo@example.test", company: "Demo Abuja Water Supply", city: "Garki", state: "FCT",
    pickupAddress: "3 Demo Test Street, Garki", pickupLat: 9.0365, pickupLng: 7.4890,
    coverageStates: ["FCT", "Nasarawa", "Niger", "Kogi", "Kwara", "Plateau", "Benue"],
  },
  {
    email: "distributor.rivers.demo@example.test", company: "Demo Port Harcourt Water Supply", city: "Port Harcourt", state: "Rivers",
    pickupAddress: "4 Demo Test Street, Port Harcourt", pickupLat: 4.8156, pickupLng: 7.0498,
    coverageStates: ["Rivers", "Bayelsa", "Delta", "Edo", "Akwa Ibom", "Cross River", "Imo", "Abia"],
  },
  {
    email: "distributor.kano.demo@example.test", company: "Demo Kano Water Supply", city: "Kano", state: "Kano",
    pickupAddress: "5 Demo Test Street, Kano", pickupLat: 12.0022, pickupLng: 8.5920,
    coverageStates: ["Kano", "Kaduna", "Katsina", "Jigawa", "Bauchi", "Sokoto", "Kebbi", "Zamfara"],
  },
];

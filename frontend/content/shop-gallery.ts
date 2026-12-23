export type GalleryImage={src:string;alt:string;label:string;scene?:boolean;detail?:"top"|"label";concept?:boolean};
const bottle=(src:string,size:string):GalleryImage[]=>[
 {src,alt:`Proposed ROCK-TAMA ${size} packaging concept`,label:"Bottle",scene:true,concept:true},
 {src,alt:`Blue cap detail of proposed ROCK-TAMA ${size} bottle`,label:"Cap detail",detail:"top",concept:true},
 {src,alt:`Label detail of proposed ROCK-TAMA ${size} bottle`,label:"Label detail",detail:"label",concept:true},
 {src:"/images/origin/origin-landscape.webp",alt:"Illustrated landscape with trees, hills and a stream",label:"Origin illustration"},
];
export const shopGallery={
 "750-pack12":[{src:"/images/herob/site/pack-12x750.webp",alt:"Concept: twelve ROCK-TAMA 750 ml blue-cap bottles grouped as a pack",label:"Pack of 12",concept:true}],
 "750ml-glass-bottle":[bottle("/images/herob/site/bottle-750ml.webp","750 ml")[0],{src:"/images/herob/site/bottle-750ml-alt.webp",alt:"ROCK-TAMA 750 ml blue-cap bottle, second view",label:"Second view",concept:true},...bottle("/images/herob/site/bottle-750ml.webp","750 ml").slice(1)],
 "1-5l-bottle":bottle("/images/herob/site/bottle-1-5l.webp","1.5 L"),
 // D-118: owner-supplied tray artwork, 24 × 750 ml.
 // D-167: owner-supplied white carton printed 24 × 75cl (unproven statements removed by scripts/prepare-herob-images.mjs).
 "750-pack24":[{src:"/images/herob/site/carton-24x750.webp",alt:"ROCK-TAMA white carton printed 24 × 75cl bottles",label:"Carton of 24",concept:true},{src:"/images/herob/site/pallet-24x750.webp",alt:"Concept: ROCK-TAMA cartons of twenty-four 75cl bottles on a pallet",label:"On a pallet",concept:true}],
 // D-167: no 12 × 1.5 L carton artwork yet; composite of twelve 1.5 L bottles until one is supplied.
 "carton-packs":[{src:"/images/herob/site/pack-12x1-5l.webp",alt:"Concept: twelve ROCK-TAMA 1.5 litre blue-cap bottles grouped as a pack",label:"12 × 1.5 L",concept:true}],
} satisfies Record<string,GalleryImage[]>;

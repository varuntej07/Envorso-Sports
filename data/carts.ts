// Relative times are fixed at the instant of the supplied sample.
export interface Cart {
  id:string; fan:string|null; emailMatch?:string; team:string; source:string; match:string;
  days:number; seats:number; section:string; sold:number; value:number; hours:number;
  lifetime:number|null; lastPurchase:string; shop:number|null; pass:boolean; email:boolean; push:boolean;
}
const club = "Seawolves";
const common = {team:club,source:"Web",pass:false,email:true,push:false};
const lower = {...common,fan:"F-204",match:"Next home match",days:4,seats:2,section:"Lower Bowl",sold:88,value:96,lifetime:14,lastPurchase:"21 days ago",shop:120,push:true};
const upper = {...common,fan:"F-511",match:"Second home match",days:18,seats:4,section:"Upper Deck",sold:41,value:140,lifetime:0,lastPurchase:"Never",shop:0};
export const carts:Cart[] = [
  {...lower,id:"C-1001",hours:3},
  {...upper,id:"C-1002",hours:26},
  {...lower,id:"C-1003",fan:"F-092",source:"App",seats:1,value:58,hours:70,lifetime:3,lastPurchase:"180 days ago",shop:35,email:false},
  {...lower,id:"C-1004",fan:"F-333",section:"Club",sold:97,seats:6,value:540,hours:1,lifetime:40,lastPurchase:"9 days ago",shop:410,pass:true},
  {...upper,id:"C-1005",fan:"F-777",match:"Previous home match",days:-2,seats:2,sold:63,value:70,hours:96,lifetime:1,lastPurchase:"300 days ago"},
  {...lower,id:"C-1006",source:"App",hours:2},
  {...common,id:"C-1007",fan:"F-618",team:"Onboarding club",match:"Club home match",days:9,seats:3,section:"Sideline",sold:55,value:105,hours:30,lifetime:2,lastPurchase:"60 days ago",shop:null},
  {...upper,id:"C-1008",fan:null,emailMatch:"F-511",hours:5,lifetime:null,lastPurchase:"Unknown",shop:null}
];

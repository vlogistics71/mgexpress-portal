/* Single customer pricing policy for dispatch, website and voice quotes. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.MGCustomerPricing=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const rates=Object.freeze(Object.fromEntries(Object.entries({
    car:{base:25,mileage:1.45,minimum:35,driverMinimum:20},
    suv:{base:25,mileage:1.45,minimum:35,driverMinimum:20},
    cargo_van:{base:35,mileage:1.90,minimum:50,driverMinimum:28},
    sprinter_van:{base:50,mileage:2.50,minimum:75,driverMinimum:38},
    box_truck:{base:75,mileage:3.25,minimum:110,driverMinimum:60}
  }).map(([k,v])=>[k,Object.freeze(v)])));
  const speeds=Object.freeze({next_day:.90,"6_hr":.95,"5_hr":1,"4_hr":1,"3_hr":1.15,"2_hr":1.30});
  const discount=.14,stopFee=12,waitFee=15;
  const token=v=>String(v??"").trim().toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"");
  const round=v=>Math.round(v*100)/100;
  const fee=v=>Math.max(0,Number(v)||0);
  function packageFees(pieceCount,weight){
    const additionalPieces=Math.max(0,Number(pieceCount)-2);
    const extraPieceFee=additionalPieces*4,heavyWeightFee=token(weight)==="over_75_lbs"?8:0;
    return {additionalPieces,extraPieceFee,heavyWeightFee,total:extraPieceFee+heavyWeightFee};
  }
  function calculate({vehicleType,deliverySpeed,serviceLevel,miles,packageFees:pkg,additionalStops=0,waitBlocks=0,handling=0,tolls=0,afterHours=false,weekend=false,returnRequired=false}){
    const rate=rates[token(vehicleType)],speed=speeds[token(deliverySpeed)];
    if(!rate||!speed||!Number.isFinite(miles)||miles<=0||!pkg||!Number.isFinite(pkg.total))return null;
    let multiplier=token(serviceLevel)==="stat"?Math.max(speed,1.5):speed;
    if(afterHours)multiplier+=.2;
    if(weekend)multiplier+=.15;
    multiplier=Math.min(multiplier,1.60);
    const mileageCharge=miles*rate.mileage;
    const outboundSubtotal=Math.max(rate.minimum,(rate.base+mileageCharge)*multiplier);
    const returnCharge=returnRequired?Math.max(rate.minimum,rate.base+mileageCharge):0;
    const deliverySubtotal=outboundSubtotal+returnCharge;
    const fees=fee(additionalStops)*stopFee+fee(waitBlocks)*waitFee+fee(handling)+fee(tolls);
    const discountedDelivery=round(deliverySubtotal*(1-discount));
    const total=round(deliverySubtotal*(1-discount)+fees+pkg.total);
    return {rate,multiplier,mileageCharge,outboundSubtotal,returnCharge,deliverySubtotal,fees,discountedDelivery,total};
  }
  return Object.freeze({rates,speeds,discount,stopFee,waitFee,packageFees,calculate,round});
});

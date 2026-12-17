/* Shared dispatch pay policy. No stored pay is changed by this helper. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.MGDriverPayPolicy=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const minimums={car:20,suv:20,cargo_van:28,sprinter_van:38,box_truck:60};
  const round=n=>Math.round((n+Number.EPSILON)*100)/100;
  const vehicleKey=v=>String(v||"").trim().toLowerCase().replace(/[^a-z0-9]+/g,"_");
  const suggested=(amount,vehicle,percent=46)=>Number(amount)>0?round(Math.max(minimums[vehicleKey(vehicle)]||0,Number(amount)*percent/100)):0;
  const charge=q=>Number(q?.approved_price??q?.customer_charge??0);
  const eligible=q=>!!q&&!q.assigned_driver_id&&!q.driver_accepted_at&&!q.picked_up_at&&!q.completed_at&&["pending","waiting_payment","ready","ready_to_dispatch","quoted","approved","pending_approval","ready_for_dispatch"].includes(String(q.status||"").toLowerCase())&&!["paid","refunded","partially_refunded"].includes(String(q.payment_status||"").toLowerCase());
  function inferredPercent(q){
    const old=charge(q),pay=Number(q?.driver_pay);
    if(!(pay>0))return 46;
    if(!(old>0))return null;
    // Historic rows have no explicit pay-mode field; matches are only a suggestion.
    for(const p of [46,50,55,40,45]){
      if(Math.abs(pay-suggested(old,q.vehicle_type,p))<.005||Math.abs(pay-round(old*p/100))<.005)return p===45?46:p;
    }
    return null;
  }
  function preview(q,amount,vehicle,recalculate){
    const changed=Number(amount)>0&&round(Number(amount))!==round(charge(q));
    const allowed=eligible(q)&&changed;
    const percent=inferredPercent(q)??46;
    const driverPay=allowed&&recalculate?suggested(amount,vehicle,percent):q?.driver_pay==null?null:Number(q.driver_pay);
    return {allowed,percent,driverPay,autoSuggested:inferredPercent(q)!==null};
  }
  return {suggested,charge,eligible,inferredPercent,preview,round};
});

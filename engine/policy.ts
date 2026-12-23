// Sources for the pilot timing:
// https://help.klaviyo.com/hc/en-us/articles/115002779411
// https://help.klaviyo.com/hc/en-us/articles/360050334651
// https://help.showpass.com/hc/en-us/articles/360024615794
// Sell-through, coupon and shop cutoffs are pilot assumptions, not measured lift.
export const policy = {
  liveClubs: ["Seawolves"],
  waitHours: 4, couponHours: 24, lowSellThrough: 50, discount: 10, maxDiscount: 15,
  shopSpend: 100, messageGapHours: 168,
};

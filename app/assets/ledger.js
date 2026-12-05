"use strict";

const Ledger = (() => {
  const maxAmount = 999999999;

  function integer(text, maximum = maxAmount) {
    const value = String(text).trim();
    if (!/^\d+$/.test(value)) return null;
    const number = Number(value);
    return Number.isSafeInteger(number) && number <= maximum ? number : null;
  }

  function fromThousands(text) {
    const parts = /^(\d+)(?:[.,](\d{1,3}))?$/.exec(String(text).trim());
    if (!parts) return null;
    const [, whole, fraction = ""] = parts;
    return integer(whole + fraction.padEnd(3, "0"));
  }

  function buyIn(player) {
    return player.entries.reduce((sum, amount) => sum + amount, 0);
  }

  function net(player) {
    return player.final - buyIn(player);
  }

  function totals(players) {
    const inPlay = players.reduce((sum, player) => sum + buyIn(player), 0);
    const counted = players.reduce((sum, player) => sum + (player.final ?? 0), 0);
    const remaining = players.filter(player => player.final === null).length;
    return { inPlay, counted, remaining, difference: counted - inPlay };
  }

  function transfers(players) {
    const score = totals(players);
    if (score.remaining || score.difference) return null;
    const balances = players.map(player => ({ name: player.name, net: net(player) }));
    const payers = balances.filter(item => item.net < 0);
    const receivers = balances.filter(item => item.net > 0);
    const result = [];
    while (payers.length && receivers.length) {
      payers.sort((a, b) => a.net - b.net);
      receivers.sort((a, b) => b.net - a.net);
      const payer = payers[0];
      const receiver = receivers[0];
      const amount = Math.min(-payer.net, receiver.net);
      result.push({ from: payer.name, to: receiver.name, amount });
      payer.net += amount;
      receiver.net -= amount;
      if (payer.net === 0) payers.shift();
      if (receiver.net === 0) receivers.shift();
    }
    return result;
  }

  function hostSettlement(players, hostPlayer, prepaid) {
    const host = hostPlayer ? hostPlayer + " (host)" : "Host (cashier)";
    const collections = [];
    const payouts = [];
    for (const player of players) {
      if (player.name === hostPlayer) continue;
      const amount = prepaid ? player.final : net(player);
      if (amount < 0) collections.push({ from: player.name, to: host, amount: -amount });
      if (amount > 0) payouts.push({ from: host, to: player.name, amount });
    }
    return {
      transfers: [...collections, ...payouts],
      collect: collections.reduce((sum, payment) => sum + payment.amount, 0),
      pay: payouts.reduce((sum, payment) => sum + payment.amount, 0)
    };
  }

  return { buyIn, net, integer, fromThousands, maxAmount, totals, transfers, hostSettlement };
})();

/* global pickletNotation */
/**
 * The arithmetic of places and poses for the visual editor (editor.js).
 *
 * A layer is still, or has a start and an end, or has poses of its own: three
 * places or more. The page's poses are as many as every posed layer's fall on,
 * so that a layer with 3 and one with 5 can be shown on one strip of 5.
 *
 * A `frame` says where a picture is: { turn, x, y } turns it about its top left
 * corner, then moves that corner to x,y. A layer attached to another has its
 * places in the other's frame.
 *
 * @typedef {{ x: number, y: number, turn: number }} At
 */
// eslint-disable-next-line no-unused-vars
var pickletPoses = (function () {
  /** Every place of a layer in order, with its turn filled in. @returns {At[]} */
  function list(layer) {
    return pickletNotation.posesOf(layer).map(([x, y, turn]) => ({ x, y, turn }));
  }

  const posed = layer => !!layer.through;

  /** Put places back, leaving out what goes without saying. Poses are all kept, even when still. */
  function put(layer, places) {
    let turn = 0;
    const written = places.map(at => {
      const place = { x: at.x, y: at.y };
      if (at.turn !== turn) place.turn = turn = at.turn;
      return place;
    });
    const [from, to] = [places[0], places[places.length - 1]];
    delete layer.end;
    delete layer.through;
    layer.start = written[0];
    if (places.length > 2) layer.through = written.slice(1, -1);
    const still = from.x === to.x && from.y === to.y && from.turn === to.turn;
    if (places.length > 2 || !still) layer.end = written[written.length - 1];
  }

  /** How many poses the page has, or 0 when every layer is still or has only a start and an end. */
  function count(layers) {
    const divisor = (a, b) => (b ? divisor(b, a % b) : a);
    const gaps = layers.filter(posed).map(layer => layer.through.length + 1);
    return gaps.length ? gaps.reduce((a, b) => (a * b) / divisor(a, b)) + 1 : 0;
  }

  /** A layer's places at each of `many` poses, evenly spaced. */
  function spread(layer, many) {
    const poses = pickletNotation.posesOf(layer);
    if (poses.length === many) return list(layer);
    return Array.from({ length: many }, (_, i) => {
      const [x, y, turn] = pickletNotation.poseAt(poses, i / (many - 1));
      return { x, y, turn };
    });
  }

  /** A new pose after number `i`: halfway to the next, or the same again after the last. */
  function add(places, i) {
    const [a, b] = [places[i], places[i + 1] || places[i]];
    const middle = key => (a[key] + b[key]) / 2;
    const between = { x: middle('x'), y: middle('y'), turn: middle('turn') };
    return [...places.slice(0, i + 1), between, ...places.slice(i + 1)];
  }

  function spin({ x, y }, degrees) {
    const angle = (degrees * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return { x: x * cos - y * sin, y: x * sin + y * cos };
  }

  const NOWHERE = { turn: 0, x: 0, y: 0 };

  /** A point in a frame, as a point outside it. */
  function out(frame, point) {
    const { x, y } = spin(point, frame.turn);
    return { x: x + frame.x, y: y + frame.y };
  }

  /** A point outside a frame, as a point in it. */
  function into(frame, point) {
    return spin({ x: point.x - frame.x, y: point.y - frame.y }, -frame.turn);
  }

  /** The frame of a picture at a place, itself in the frame `on`. */
  function frame(at, pivot, on = NOWHERE) {
    const corner = spin({ x: -pivot.x, y: -pivot.y }, at.turn);
    const moved = { x: at.x + pivot.x + corner.x, y: at.y + pivot.y + corner.y };
    return { turn: on.turn + at.turn, ...out(on, moved) };
  }

  /** The place in the frame `to` that looks the same as `at` does in the frame `from`. */
  function carry(at, pivot, from, to) {
    const pin = into(to, out(from, { x: at.x + pivot.x, y: at.y + pivot.y }));
    return { x: pin.x - pivot.x, y: pin.y - pivot.y, turn: at.turn + from.turn - to.turn };
  }

  /** The place that looks the same as `at` once the picture turns about `next` and not `pivot`. */
  function repin(at, pivot, next) {
    const gap = { x: pivot.x - next.x, y: pivot.y - next.y };
    const turned = spin(gap, at.turn);
    return { x: at.x + gap.x - turned.x, y: at.y + gap.y - turned.y, turn: at.turn };
  }

  return { list, posed, put, count, spread, add, spin, NOWHERE, out, into, frame, carry, repin };
})();

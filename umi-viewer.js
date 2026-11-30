import * as THREE from 'three';
import { OrbitControls } from './assets/umi/vendor/OrbitControls.js';

const root = document.getElementById('umi-3d');
const asset = name => new URL(`./assets/umi/${name}`, import.meta.url);
const point = xyz => new THREE.Vector3(...xyz);

// Assembly coordinates in millimeters. Fingertip origins follow the three mounting holes.
const arms = [
  {
    geometry: 'arm_left',
    marker: [-72.69, 93.34, 32.32],
    board: [-76.6, 58.15, 58],
    fingertip: [-69.08, 65.45, 86.37],
    fingertipScaleX: 1,
  },
  {
    geometry: 'arm_right',
    marker: [48.84, 93.34, 32.21],
    board: [52.89, 58.15, 58],
    fingertip: [45.37, 65.45, 86.37],
    fingertipScaleX: -1,
  },
];
const detailArm = arms[0];
const hubCenter = [77, 124, -54];
const collectionScreenArea = { left: 575, top: 119, width: 390, height: 229 };

const views = {
  overview: {
    text: 'The handheld iPhone records vision, motion and touch for review on the computer.',
    target: [85, 88, 42], direction: [.7, .60, 1.35], distance: 550, fitAspect: 1.34,
  },
  phone: {
    text: 'The iPhone records wrist RGB, ARKit poses, and tactile readings. The recordings can be sent to the computer over Wi-Fi.',
    target: [172, 128, -68], direction: [.42, .26, 1], distance: 438, fitAspect: 1.93,
  },
  wiring: {
    text: 'Each magnetometer board connects to its own microcontroller. Two separate cables supply power from the iPhone hub.',
    target: [-4, 110, 18], direction: [.15, -.46, 1.28], distance: 370,
  },
  fingertip: {
    text: 'The paired PETG flexures support the contact face. Two magnets sit in recesses behind it, facing the fixed magnetometer board.',
    target: detailArm.fingertip, direction: [-.82, .28, 1.32], distance: 290, fitAspect: 1.38,
  },
};

async function loadMeshes() {
  const [description, payload] = await Promise.all(['umi-meshes.json', 'umi-meshes.bin'].map(async name => {
    const url = asset(name);
    url.searchParams.set('v', '3');
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Cannot load ${name}`);
    return name.endsWith('.json') ? response.json() : response.arrayBuffer();
  }));
  return Object.fromEntries(Object.entries(description).map(([name, data]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(payload, data.positionOffset, data.positionCount), 3));
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(payload, data.indexOffset, data.indexCount), 1));
    geometry.computeVertexNormals();
    return [name, geometry];
  }));
}

async function loadCollectionScreen() {
  const texture = await new THREE.TextureLoader().loadAsync(new URL('./assets/wifi.jpg', import.meta.url).href);
  const { left, top, width, height } = collectionScreenArea;
  const { naturalWidth, naturalHeight } = texture.image;
  // Sample the capture UI inside the monitor in the Untethered Collection figure.
  texture.repeat.set((width - 1) / naturalWidth, (height - 1) / naturalHeight);
  texture.offset.set((left + .5) / naturalWidth, 1 - (top + height - .5) / naturalHeight);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function markerTexture(id) {
  const layouts = ['1011010100110010', '0000111110011010'];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#191918'; ctx.fillRect(8, 8, 48, 48);
  ctx.fillStyle = '#fff';
  Array.from(layouts[id]).forEach((bit, index) => {
    if (bit === '1') ctx.fillRect(16 + index % 4 * 8, 16 + Math.floor(index / 4) * 8, 8, 8);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function wifiMarkerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  for (const radius of [25, 44, 63]) {
    ctx.beginPath();
    ctx.arc(64, 94, radius, -3 * Math.PI / 4, -Math.PI / 4);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(64, 94, 5.5, 0, 2 * Math.PI);
  ctx.fill();
  return new THREE.CanvasTexture(canvas);
}

function roundedProfile(width, height, radius, x = 0, y = 0) {
  const left = x - width / 2, right = x + width / 2;
  const bottom = y - height / 2, top = y + height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(left + radius, bottom);
  shape.lineTo(right - radius, bottom);
  shape.quadraticCurveTo(right, bottom, right, bottom + radius);
  shape.lineTo(right, top - radius);
  shape.quadraticCurveTo(right, top, right - radius, top);
  shape.lineTo(left + radius, top);
  shape.quadraticCurveTo(left, top, left, top - radius);
  shape.lineTo(left, bottom + radius);
  shape.quadraticCurveTo(left, bottom, left + radius, bottom);
  shape.closePath();
  return shape;
}

function makeCollectionScene(rig, screenTexture) {
  const collection = new THREE.Group();
  collection.name = 'Collection computer and signal';
  const computer = new THREE.Group();
  computer.name = 'Collection computer';
  computer.position.set(-365, -31, -114);
  computer.rotation.y = .39;
  collection.add(computer);

  const display = new THREE.Group();
  display.position.set(0, 113, 0);
  display.rotation.x = -.072;
  computer.add(display);

  const screenWidth = 222;
  const screenHeight = screenWidth * collectionScreenArea.height / collectionScreenArea.width;
  const frameMaterial = new THREE.MeshStandardMaterial({ color: '#30363d', roughness: .62 });
  const standMaterial = new THREE.MeshStandardMaterial({ color: '#535b63', roughness: .55, metalness: .18 });
  const roundedBody = (width, height, depth, radius) => new THREE.ExtrudeGeometry(
    roundedProfile(width, height, radius),
    { depth, bevelEnabled: true, bevelSize: .6, bevelThickness: .6, bevelSegments: 2, curveSegments: 8 },
  );
  const frame = new THREE.Mesh(roundedBody(screenWidth + 12, screenHeight + 16, 8, 4), frameMaterial);
  frame.position.z = -8;
  display.add(frame);

  const screen = new THREE.Mesh(new THREE.PlaneGeometry(screenWidth, screenHeight),
    new THREE.MeshBasicMaterial({ map: screenTexture, color: screenTexture ? '#fff' : '#171b20', toneMapped: false }));
  screen.name = 'Untethered Collection screen';
  screen.position.set(0, 2, .9);
  display.add(screen);

  const footShape = roundedBody(117, 53, 4, 6).rotateX(-Math.PI / 2);
  const foot = new THREE.Mesh(footShape, standMaterial);
  foot.position.set(0, .6, -8);
  computer.add(foot);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(17, 43, 14), standMaterial);
  neck.position.set(0, 24, -10);
  computer.add(neck);

  const fromPhone = rig.localToWorld(point([48, 205, -50]));
  const atComputer = display.localToWorld(point([screenWidth / 2 + 10, screenHeight * .37, 2]));
  const control = fromPhone.clone().lerp(atComputer, .49).add(point([0, 46, 17]));
  const path = new THREE.QuadraticBezierCurve3(fromPhone, control, atComputer);
  const wirelessColor = '#5a6baf';
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(path.getPoints(36)),
    new THREE.LineDashedMaterial({ color: wirelessColor, dashSize: 5, gapSize: 5, transparent: true, opacity: .88 }));
  line.name = 'Wireless signal path';
  line.computeLineDistances();
  collection.add(line);

  const arrow = new THREE.Mesh(new THREE.ConeGeometry(2.4, 7, 12), new THREE.MeshBasicMaterial({ color: wirelessColor }));
  arrow.position.copy(path.getPoint(.985));
  arrow.quaternion.setFromUnitVectors(point([0, 1, 0]), path.getTangent(1));
  collection.add(arrow);

  const wifiMarkers = new THREE.Group();
  wifiMarkers.name = 'Wi-Fi markers';
  const wifiMaterial = new THREE.SpriteMaterial({
    map: wifiMarkerTexture(), color: wirelessColor, toneMapped: false, depthWrite: false,
  });
  const wifiPositions = [
    rig.localToWorld(point([28, 235, -55])),
    display.localToWorld(point([0, screenHeight / 2 + 33, 2])),
  ];
  for (const position of wifiPositions) {
    const marker = new THREE.Sprite(wifiMaterial);
    marker.position.copy(position);
    marker.scale.set(42, 42, 1);
    wifiMarkers.add(marker);
  }
  collection.add(wifiMarkers);
  return { collection, wifiMarkers };
}

function assemble(scene, geometry) {
  const rig = new THREE.Group();
  // The mesh bundle swaps CAD Y and Z. Negate X to display a right-handed assembly.
  rig.scale.x = -1;
  const context = new THREE.Group();
  const wiringMeshes = new Set();
  const wiringParts = [];
  rig.add(context);
  scene.add(rig);
  const material = (color, options) => new THREE.MeshStandardMaterial({ color, roughness: .67, ...options });
  const colors = {
    shell: material('#f0eee8', {flatShading:true}), mechanism: material('#8a8880', {flatShading:true}),
    phone: material('#bac6be', {roughness:.32}), screen: material('#303534', {roughness:.24}),
    cameraRims: material('#869b92', {metalness:.17}), optics: material('#354850', {roughness:.22}),
    phoneMount: material('#575953', {flatShading:true}), arm: material('#ece9e2', {flatShading:true}),
    flexure: material('#ed591c', {flatShading:true}), face: material('#272827', {flatShading:true}),
    controller: material('#47395c'), chip: material('#252826'),
    gold: material('#d5ac58', {metalness:.35}), metal: material('#c8cdd0', {roughness:.31,metalness:.46}),
    cable: material('#333631'),
    hub: material('#8897ae', {roughness: .34, metalness: .45}),
    hubCap: material('#30343c', {roughness: .47}), port: material('#181a1f'),
    magnetometerPcb: material('#145b3a', {roughness: .46}),
    socket: material('#e6ddc3', {roughness: .58}),
  };
  function mesh(parent, shape, finish, xyz, focus) {
    const m = new THREE.Mesh(shape, finish);
    if (xyz) m.position.set(...xyz);
    if (focus) m.userData.focus = focus;
    parent.add(m);
    return m;
  }
  const box = (parent, dims, color, xyz, focus) => mesh(parent, new THREE.BoxGeometry(...dims), color, xyz, focus);
  function keepWiringVisible(object) {
    object.traverse(item => { if (item.isMesh) wiringMeshes.add(item); });
  }

  function labelWiringPart(name, object, anchor, lift) {
    keepWiringVisible(object);
    wiringParts.push({ name, object, anchor: point(anchor), lift });
  }

  mesh(context, geometry.shell, colors.shell);
  mesh(context, geometry.mechanism, colors.mechanism);
  mesh(context, geometry.phoneMount, colors.phoneMount, null, 'phone');
  const phone = new THREE.Group();
  context.add(phone);
  for (const key of ['phone', 'screen', 'cameraRims', 'optics']) {
    mesh(phone, geometry[key], colors[key], null, 'phone');
  }
  labelWiringPart('iPhone', phone, [29, 173, -51], -24);

  function cable(name, coords, radius, finish, parent = context) {
    const path = new THREE.CatmullRomCurve3(coords.map(point));
    const m = mesh(parent, new THREE.TubeGeometry(path, 56, radius, 10, false), finish, null, 'wiring');
    m.name = name;
    wiringMeshes.add(m);
  }
  function addPhoneHub() {
    const [x, y, z] = hubCenter;
    const hub = new THREE.Group();
    hub.name = 'iPhone expansion hub';
    hub.userData.focus = 'wiring';
    hub.position.set(x, y, z);
    context.add(hub);

    const length = 78, halfLength = length / 2;
    const halfDepth = 9, halfHeight = 5.5, corner = 2.7, wall = 1.1;
    const faceEdge = halfHeight - corner;
    const extrude = (profile, depth) => new THREE.ExtrudeGeometry(profile, {
      depth, bevelEnabled: false, curveSegments: 8,
    });
    const alongX = (profile, depth) => extrude(profile, depth).rotateY(Math.PI / 2);

    // Open the front of the extruded housing for the recessed port panel.
    const section = new THREE.Shape();
    section.moveTo(-halfDepth, faceEdge);
    section.quadraticCurveTo(-halfDepth, halfHeight, -halfDepth + corner, halfHeight);
    section.lineTo(halfDepth - corner, halfHeight);
    section.quadraticCurveTo(halfDepth, halfHeight, halfDepth, faceEdge);
    section.lineTo(halfDepth, -faceEdge);
    section.quadraticCurveTo(halfDepth, -halfHeight, halfDepth - corner, -halfHeight);
    section.lineTo(-halfDepth + corner, -halfHeight);
    section.quadraticCurveTo(-halfDepth, -halfHeight, -halfDepth, -faceEdge);
    section.lineTo(-halfDepth + wall, -faceEdge);
    section.lineTo(-halfDepth + wall, -halfHeight + wall);
    section.lineTo(halfDepth - wall, -halfHeight + wall);
    section.lineTo(halfDepth - wall, halfHeight - wall);
    section.lineTo(-halfDepth + wall, halfHeight - wall);
    section.lineTo(-halfDepth + wall, faceEdge);
    section.closePath();
    mesh(hub, alongX(section, length), colors.hub, [-halfLength, 0, 0]);

    const panel = roundedProfile(length, 2 * faceEdge + .04, .16);
    const audioSocket = new THREE.Path();
    audioSocket.absarc(-24, 0, 1.75, 0, 2 * Math.PI, true);
    panel.holes.push(audioSocket);
    const sidePowerPortX = 7;
    const dataPorts = [
      { x: -10, width: 8.5, height: 2.8, radius: 1.4, tabHeight: .55, tabY: 0 },
      { x: sidePowerPortX, width: 12.5, height: 4.5, radius: .35, tabHeight: 1.15, tabY: -.72 },
      { x: 25, width: 8.5, height: 2.8, radius: 1.4, tabHeight: .55, tabY: 0 },
    ];
    box(hub, [4.6, 4.5, .8], colors.port, [-24, 0, 6]);
    for (const port of dataPorts) {
      panel.holes.push(roundedProfile(port.width, port.height, port.radius, port.x));
      box(hub, [port.width + 1.2, port.height + .7, .8], colors.port, [port.x, 0, 6]);
      box(hub, [port.width - 1.6, port.tabHeight, 1.1], colors.hubCap, [port.x, port.tabY, 6.8]);
    }
    mesh(hub, extrude(panel, .92), colors.hub, [0, 0, halfDepth - .92]);

    const innerCap = roundedProfile(17.9, 10.9, 2.65);
    innerCap.holes.push(roundedProfile(12.5, 4.5, .35));
    mesh(hub, alongX(innerCap, .9), colors.hubCap, [-halfLength + .04, 0, 0]);
    mesh(hub, alongX(roundedProfile(17.9, 10.9, 2.65), .9), colors.hubCap, [halfLength - .94, 0, 0]);
    mesh(hub, alongX(roundedProfile(6, 4.9, 2.25), 3.5), colors.cable, [halfLength - .2, 0, 0]);

    const port = new THREE.Group();
    port.name = 'iPhone connector';
    port.position.set(100.14, 171.08, -55.94);
    port.rotation.x = .26;
    port.userData.focus = 'wiring';
    context.add(port);
    mesh(port, alongX(roundedProfile(3.15, 8.5, 1.5), 3.7), colors.metal, [-.4, 0, 0]);
    mesh(port, alongX(roundedProfile(6.1, 10.8, 1.4), 10.8), colors.hub, [3.15, 0, 0]);
    mesh(port, alongX(roundedProfile(4.6, 5.6, 2.1), 3.7), colors.hubCap, [13.75, 0, 0]);
    keepWiringVisible(port);

    cable('Hub pigtail', [[117.45, 171.08, -55.94], [126, 170.8, -55.8], [132, 164.7, -54.8],
      [134, 151, -54.5], [132, 134, -54], [126, 124.8, -54], [x + halfLength + 3.1, y, z]], 1.65, colors.cable);

    function connectPowerLead(name, socket, yaw) {
      const plug = new THREE.Group();
      plug.name = name;
      plug.position.set(...socket);
      plug.rotation.y = yaw;
      hub.add(plug);
      mesh(plug, extrude(roundedProfile(12.1, 4.2, .3), 3), colors.metal, [0, 0, -1.4]);
      mesh(plug, extrude(roundedProfile(13.6, 7, 1.35), 10.5), colors.hubCap, [0, 0, 1.1]);
      mesh(plug, extrude(roundedProfile(6, 4.9, 2.25), 2.6), colors.cable, [0, 0, 11.4]);
      return context.worldToLocal(plug.localToWorld(point([0, 0, 13.8]))).toArray();
    }

    const outlets = [
      connectPowerLead('Left MCU hub plug', [-halfLength, 0, 0], -Math.PI / 2),
      connectPowerLead('Right MCU hub plug', [sidePowerPortX, 0, halfDepth], 0),
    ];
    labelWiringPart('USB hub', hub, [0, 0, halfDepth], -9);
    return outlets;
  }

  const [leftHubOutlet, rightHubOutlet] = addPhoneHub();
  const powerRoutes = [
    [leftHubOutlet, [17, 121, -60], [24, 111, -76], [38, 91, -92],
      [45, 72, -90], [12, 61, -94], [-23, 60, -91], [-54, 60, -72], [-77, 61, -41],
      [-81, 61, -8], [-81, 57, 17], [-76.6, 56.85, 32]],
    [rightHubOutlet, [84, 123, -23], [86, 116, -16], [88, 100, -14],
      [87, 81, -11], [81, 66, 0], [71, 60, 16], [53.7, 56.85, 32]],
  ];

  function makeMagnetometerModule() {
    // The two parts share a seat on the inward face of the arm.
    const mountingPlate = new THREE.Group();
    const magnetometerBoard = new THREE.Group();
    mountingPlate.name = 'Sensor mounting plate';
    magnetometerBoard.name = 'Magnetometer board';
    mountingPlate.position.set(3.56, 0, -1.65);
    mountingPlate.rotation.set(0, Math.PI / 2, -Math.PI / 2);
    magnetometerBoard.position.copy(mountingPlate.position).add(new THREE.Vector3(2, 0, 0));
    magnetometerBoard.rotation.copy(mountingPlate.rotation);
    const plate = roundedProfile(23, 29, 1.1, 0, -4.2);
    const board = new THREE.Shape();
    board.moveTo(-8.6, -10);
    board.lineTo(-5, -10);
    board.lineTo(-5, -18.4);
    board.quadraticCurveTo(-5, -19, -4.4, -19);
    board.lineTo(4.4, -19);
    board.quadraticCurveTo(5, -19, 5, -18.4);
    board.lineTo(5, -10);
    board.lineTo(8.6, -10);
    board.quadraticCurveTo(10, -10, 10, -8.6);
    board.lineTo(10, 8.6);
    board.quadraticCurveTo(10, 10, 8.6, 10);
    board.lineTo(-8.6, 10);
    board.quadraticCurveTo(-10, 10, -10, 8.6);
    board.lineTo(-10, -8.6);
    board.quadraticCurveTo(-10, -10, -8.6, -10);
    board.closePath();

    // Hole and chip positions follow the rigid 5X PCB used by eFlesh.
    for (const x of [-8, 8]) {
      for (const y of [-8, 8]) {
        const hole = new THREE.Path();
        hole.absarc(x, y, 1.2, 0, 2 * Math.PI, true);
        board.holes.push(hole);
        mesh(magnetometerBoard, new THREE.RingGeometry(1.2, 1.65, 24), colors.metal, [x, y, 1.61]);
      }
    }
    const extrusionOptions = { bevelEnabled: false, curveSegments: 8 };
    mesh(mountingPlate, new THREE.ExtrudeGeometry(plate, {...extrusionOptions, depth: 2}), colors.face);
    mesh(magnetometerBoard, new THREE.ExtrudeGeometry(board, {...extrusionOptions, depth: 1.6}), colors.magnetometerPcb);
    for (const [x, y] of [[0, 0], [-7, 0], [7, 0], [0, -7], [0, 7]]) {
      const sensor = box(magnetometerBoard, [3, 3, .85], colors.chip, [x, y, 2]);
      sensor.name = 'Magnetometer';
    }
    for (const [x, y] of [[-3.1, 7.2], [3, -.3], [-7, -3.2], [.3, -3.1], [6.7, -3.2], [0, -11.4], [2.8, -11.4]]) {
      box(magnetometerBoard, [1.05, .55, .3], colors.socket, [x, y, 1.75]);
    }
    box(magnetometerBoard, [6.2, 4.15, 2.65], colors.socket, [0, -15.5, 2.9]);
    box(magnetometerBoard, [4.6, .2, 1.45], colors.port, [0, -17.6, 2.9]);
    for (const x of [-1.5, -.5, .5, 1.5]) {
      box(magnetometerBoard, [.28, .9, .22], colors.metal, [x, -13.25, 1.72]);
    }
    return { mountingPlate, magnetometerBoard };
  }

  // Reuse the same individual print parts in the assembled and exploded views.
  const flexures = new THREE.Group();
  flexures.name = 'Paired PETG flexures';
  mesh(flexures, geometry.upperFlexure, colors.flexure);
  mesh(flexures, geometry.lowerFlexure, colors.flexure);

  const contactGeometry = geometry.contactFace.clone();
  contactGeometry.computeBoundingBox();
  const contactCenter = contactGeometry.boundingBox.getCenter(new THREE.Vector3());
  contactGeometry.translate(-contactCenter.x, -contactCenter.y, -contactCenter.z);
  const contactFace = new THREE.Mesh(contactGeometry, colors.face);
  contactFace.name = 'Replaceable contact face';
  contactFace.position.copy(contactCenter);

  // The contact-face print mesh has two 6.2 mm diameter pockets, 3 mm deep.
  const magnets = new THREE.Group();
  magnets.name = 'Cylindrical magnets';
  const magnetCenters = [[17.94, -10.8852, -1.784], [17.94, 1.0547, -1.7156]].map(point);
  magnets.position.copy(magnetCenters[0]).lerp(magnetCenters[1], .5);
  const magnetShape = new THREE.CylinderGeometry(3, 3, 2.98, 48).rotateZ(Math.PI / 2);
  for (const center of magnetCenters) {
    const magnet = mesh(magnets, magnetShape, colors.metal, center.clone().sub(magnets.position).toArray());
    magnet.name = 'Cylindrical magnet';
  }

  const { mountingPlate, magnetometerBoard } = makeMagnetometerModule();
  const signalWireColors = ['#2b2927', '#bd4d3e', '#d1a13a', '#e6dbc6'].map(color => material(color));
  // The connector ends are computed from the assembled parts. These points guide the loop around the jaw.
  const signalRoute = [
    [[8.35, 0, 22.2], [0, -1, 0]],
    [[5.2, .05, 25.6], [.20, -.74, .64]],
    [[-1.5, .05, 27.5], [.16, -.45, .88]],
    [[-9.2, -.3, 27], [.02, -.28, .96]],
    [[-17.7, -2.3, 23.9], [.38, .18, .91]],
    [[-24.7, -6.3, 17.4], [.79, .28, .54]],
    [[-25.9, -9.1, 6.7], [.92, .39, .08]],
    [[-26.2, -10, -3.6], [.98, .18, 0]],
    [[-24.4, -10.85, -12], [.81, .15, .57]],
    [[-17.8, -10.6, -15.8], [.15, .80, .58]],
    [[-11.3, -10.55, -14.45], [.40, .88, .24]],
    [[-8.2, -10.2, -12.95], [.97, .22, 0]],
  ];

  function connectMagnetometer(side, assembly, board, mcuPlug, scaleX) {
    const boardPlug = box(board, [5.2, 2.85, 2.05], colors.socket, [0, -18.85, 2.9], 'wiring');
    boardPlug.name = 'Magnetometer signal plug';
    for (const [index, color] of signalWireColors.entries()) {
      const offset = index - 1.5;
      const from = assembly.worldToLocal(boardPlug.localToWorld(point([offset, -1.35, 0])));
      const to = assembly.worldToLocal(mcuPlug.localToWorld(point([offset * scaleX, 0, 1.35])));
      const route = signalRoute.map(([position, direction]) => point(position)
        .addScaledVector(point(direction), offset).toArray());
      cable(`${side} magnetometer wire ${index + 1}`, [from.toArray(), ...route, to.toArray()], .3, color, assembly);
    }
  }

  const explodeParts = [];
  let assembledFingertip, explodedFingertip;
  for (const [index, arm] of arms.entries()) {
    mesh(context, geometry[arm.geometry], colors.arm);
    const marker = mesh(context, new THREE.PlaneGeometry(16, 16), new THREE.MeshBasicMaterial({map: markerTexture(index)}), arm.marker);
    marker.rotation.x = -Math.PI / 2;
    marker.scale.x = -1; // Preserve the marker artwork in world coordinates.

    const mcu = new THREE.Group();
    const side = index === 0 ? 'Left' : 'Right';
    mcu.name = `${side} MCU`;
    mcu.position.set(...arm.board);
    context.add(mcu);
    box(mcu,[18,1.7,22],colors.controller,[0,0,0],'wiring');
    box(mcu,[9,2.7,9],colors.chip,[0,-1.9,2],'wiring');
    box(mcu,[6,3.2,6],colors.metal,[0,-1.3,-9],'wiring');
    const plug = box(mcu, [7.8, 4.2, 6.8], colors.hubCap, [0, -1.3, -15.35], 'wiring');
    plug.name = 'MCU power plug';
    const mcuCableEnd = mcu.position.clone().add(plug.position);
    mcuCableEnd.z -= plug.geometry.parameters.depth / 2 - .2;
    cable(`${side} tactile cable`, [...powerRoutes[index], mcuCableEnd.toArray()], 1.65, colors.cable);
    box(mcu, [6, 2.65, 4.15], colors.socket, [0, -2.16, 8.85], 'wiring');
    const mcuSignalPlug = box(mcu, [5.2, 2.05, 2.85], colors.socket, [0, -2.16, 12.25], 'wiring');
    mcuSignalPlug.name = 'MCU signal plug';
    for (const edge of [-1,1]) {
      for (let j = -3; j <= 3; j++) box(mcu,[1.4,1,1.4],colors.gold,[edge*7.6,-1,j*2.3],'wiring');
    }

    labelWiringPart(`${side} MCU`, mcu, [0, -1.2, 2], 21);

    const finger = new THREE.Group();
    const hasDetailView = arm === detailArm;
    finger.position.set(...arm.fingertip);
    finger.scale.x = arm.fingertipScaleX;
    (hasDetailView ? rig : context).add(finger);

    const assembled = new THREE.Group();
    const sensorBoard = magnetometerBoard.clone();
    assembled.add(flexures.clone(), contactFace.clone(), magnets.clone(), mountingPlate.clone(), sensorBoard);
    assembled.userData.focus = 'fingertip';
    finger.add(assembled);
    connectMagnetometer(side, assembled, sensorBoard, mcuSignalPlug, arm.fingertipScaleX);
    labelWiringPart(`${side} sensor`, sensorBoard, [0, 0, 2.45], -21);
    if (!hasDetailView) continue;

    assembledFingertip = assembled;
    explodedFingertip = new THREE.Group();
    explodedFingertip.visible = false;
    finger.add(explodedFingertip);
    const addLayer = (part, offsetX, name, anchor, below = false) => {
      const group = new THREE.Group();
      group.position.copy(part.position);
      part.position.set(0, 0, 0);
      group.userData.focus = 'fingertip';
      group.add(part);
      explodedFingertip.add(group);
      explodeParts.push({
        group, assembledX: group.position.x, offsetX, name, object: part, anchor: point(anchor), below,
      });
    };
    // Both flexures share one layer so their relative position stays fixed.
    addLayer(flexures.clone(), -90, 'PETG flexures', [.5551, 19.5633, 1.8821]);
    addLayer(mountingPlate.clone(), -36, 'Sensor mount', [0, -4.2, 2], true);
    addLayer(magnetometerBoard.clone(), 4, 'Magnetometer', [0, 0, 2.45]);
    addLayer(magnets.clone(), 33, 'Cylindrical magnets', [1.49, -5.97, -.034], true);
    addLayer(contactFace.clone(), 70, 'Contact face', [1.75, 0, 0]);
  }
  return { rig, context, explodeParts, assembledFingertip, explodedFingertip, wiringMeshes, wiringParts };
}

async function start() {
  const stage = document.getElementById('umi-stage');
  const status = document.getElementById('umi-status');
  const hotspots = document.getElementById('umi-hotspots');
  const footer = document.getElementById('umi-stage-footer');
  const calloutOverlay = document.getElementById('umi-callouts');
  const viewButtons = [...root.querySelectorAll('.umi-view-controls button')];
  let renderer;
  try {
    const [geometry, collectionScreen] = await Promise.all([loadMeshes(), loadCollectionScreen().catch(() => null)]);
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.setAttribute('aria-label', 'Rotatable 3D model of the PrintTac UMI and its collection computer');
    document.getElementById('umi-canvas').append(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 2, 3000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = false;
    controls.minDistance = 82;
    controls.maxDistance = 1450;
    // Keep wheel scrolling available to visitors reading the page.
    renderer.domElement.addEventListener('wheel', event => {
      if (!event.ctrlKey && document.activeElement !== renderer.domElement) event.stopImmediatePropagation();
    }, { capture: true, passive: true });
    renderer.domElement.tabIndex = 0;
    scene.add(new THREE.HemisphereLight('#fcf9f3', '#a6a39d', 2));
    function light(xyz, color, intensity) {
      const source = new THREE.DirectionalLight(color, intensity);
      source.position.set(...xyz);
      scene.add(source);
    }
    light([150,230,190], '#fff1dc', 2.5);
    light([-150,80,65], '#daeaff', 1.25);
    light([0,110,-210], '#ffffff', 1.45);

    const { rig, context, explodeParts, assembledFingertip, explodedFingertip, wiringMeshes, wiringParts } = assemble(scene, geometry);
    const { collection: collectionScene, wifiMarkers } = makeCollectionScene(rig, collectionScreen);
    scene.add(collectionScene);
    const fadingMaterials = [];
    for (const [group, fadeOnExplode] of [[context, true], [assembledFingertip, false]]) {
      group.traverse(item => {
        if (!item.isMesh) return;
        item.material = item.material.clone();
        fadingMaterials.push({ material: item.material, fadeOnExplode, electrical: wiringMeshes.has(item) });
      });
    }
    function makeCallouts(parts) {
      const layer = document.createElement('div');
      layer.hidden = true;
      calloutOverlay.append(layer);
      const labels = parts.map(part => {
        const callout = document.createElement('span');
        const leader = document.createElement('span');
        const label = document.createElement('span');
        leader.className = 'umi-callout-leader';
        leader.setAttribute('aria-hidden', 'true');
        label.className = 'umi-callout-label';
        label.textContent = part.name;
        callout.append(leader, label);
        layer.append(callout);
        return { ...part, callout, leader, label };
      });
      return { layer, labels };
    }
    const calloutGroups = { wiring: makeCallouts(wiringParts), fingertip: makeCallouts(explodeParts) };
    const modelPoint = xyz => rig.localToWorld(point(xyz));
    const pins = {
      phone: { anchor: modelPoint([-12,176,-40]), offset: [-80,-27] },
      wiring: { anchor: modelPoint(hubCenter), offset: [-126, 54] },
      fingertip: { anchor: modelPoint(detailArm.fingertip), offset: [7,-27] },
    };
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const projection = new THREE.Vector3();
    const picker = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let currentView = 'overview';
    let expansion = 0;
    let animation = null;
    let frame = null;
    let pointerDown = null;

    function projectAnchor(anchor, width, height) {
      projection.copy(anchor).project(camera);
      if (Math.abs(projection.x) > 1 || Math.abs(projection.y) > 1 || Math.abs(projection.z) > 1) return null;
      return { x: (projection.x + 1) * width / 2, y: (1 - projection.y) * height / 2 };
    }

    function placeLabel(element, anchor, [dx, dy]) {
      const width = stage.clientWidth, height = stage.clientHeight;
      const projected = projectAnchor(anchor, width, height);
      element.hidden = !projected;
      if (!projected) return;
      const x = THREE.MathUtils.clamp(projected.x + dx, 6, width - element.offsetWidth - 6);
      const y = THREE.MathUtils.clamp(projected.y + dy, 6, height - element.offsetHeight - 6);
      element.style.transform = `translate(${x}px, ${y}px)`;
    }

    function measureCallouts(labels, width, height) {
      const entries = [];
      for (const part of labels) {
        const anchor = projectAnchor(part.object.localToWorld(part.anchor.clone()), width, height);
        part.callout.hidden = !anchor;
        if (!anchor) continue;
        entries.push({ ...part, anchor, labelWidth: part.label.offsetWidth, labelHeight: part.label.offsetHeight });
      }
      return entries;
    }

    function distributeLabels(entries, first, last) {
      const labelSize = entries.reduce((size, entry) => size + entry.size, 0);
      const gaps = Math.max(1, entries.length - 1);
      const gap = THREE.MathUtils.clamp((last - first - labelSize) / gaps, 3, 7);
      let next = first;
      for (const entry of entries) {
        entry.start = Math.max(entry.start, next);
        next = entry.start + entry.size + gap;
      }
      next = last;
      for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i];
        entry.start = Math.min(entry.start, next - entry.size);
        next = entry.start - gap;
      }
    }

    function placeCallout(entry, x, y) {
      const { label, leader, anchor, labelWidth, labelHeight } = entry;
      const dx = THREE.MathUtils.clamp(anchor.x, x + 4, x + labelWidth - 4) - anchor.x;
      const dy = THREE.MathUtils.clamp(anchor.y, y + 4, y + labelHeight - 4) - anchor.y;
      label.style.transform = `translate(${x}px, ${y}px)`;
      leader.style.width = `${Math.hypot(dx, dy)}px`;
      leader.style.transform = `translate(${anchor.x}px, ${anchor.y}px) rotate(${Math.atan2(dy, dx)}rad)`;
    }

    function placeWiringLabels(entries, width, height) {
      const padding = 8, middle = width / 2;
      const leadLength = width < 500 ? 13 : 24;
      const columns = [[], []];
      for (const entry of entries) {
        const { anchor, labelWidth, labelHeight } = entry;
        const left = anchor.x < middle;
        entry.x = left
          ? THREE.MathUtils.clamp(anchor.x - leadLength - labelWidth, padding, middle - labelWidth - padding)
          : THREE.MathUtils.clamp(anchor.x + leadLength, middle + padding, width - labelWidth - padding);
        entry.start = anchor.y - labelHeight / 2 + entry.lift;
        entry.size = labelHeight;
        columns[left ? 0 : 1].push(entry);
      }
      for (const column of columns) {
        column.sort((a, b) => a.start - b.start);
        distributeLabels(column, padding, height - 50);
        for (const entry of column) placeCallout(entry, entry.x, entry.start);
      }
    }

    const partBounds = new THREE.Box3();
    const corner = new THREE.Vector3();
    function placeFingertipLabels(entries, width, height) {
      const padding = 8;
      const rows = [[], []];
      let top = height, bottom = 0, labelHeight = 0;
      for (const entry of entries) {
        entry.start = entry.anchor.x - entry.labelWidth / 2;
        entry.size = entry.labelWidth;
        rows[entry.below ? 1 : 0].push(entry);
        labelHeight = Math.max(labelHeight, entry.labelHeight);
        top = Math.min(top, entry.anchor.y);
        bottom = Math.max(bottom, entry.anchor.y);
        const { min, max } = partBounds.setFromObject(entry.object);
        for (const x of [min.x, max.x]) {
          for (const y of [min.y, max.y]) {
            for (const z of [min.z, max.z]) {
              corner.set(x, y, z).project(camera);
              if (Math.abs(corner.z) > 1) continue;
              const pixelY = (1 - corner.y) * height / 2;
              top = Math.min(top, pixelY);
              bottom = Math.max(bottom, pixelY);
            }
          }
        }
      }
      const upperRow = THREE.MathUtils.clamp(top - labelHeight - 14, padding, height - 58 - 2 * labelHeight);
      const lowerRow = THREE.MathUtils.clamp(bottom + 14, upperRow + labelHeight + 7, height - 50 - labelHeight);
      for (const [rowIndex, row] of rows.entries()) {
        row.sort((a, b) => a.anchor.x - b.anchor.x);
        distributeLabels(row, padding, width - padding);
        for (const entry of row) placeCallout(entry, entry.start, rowIndex === 0 ? upperRow : lowerRow);
      }
    }

    function cameraPose(view) {
      const target = modelPoint(view.target);
      const fit = Math.max(1, (view.fitAspect ?? 1.18) / camera.aspect);
      const position = point(view.direction).normalize().multiplyScalar(view.distance * fit).add(target);
      return { position, target };
    }
    function render(now) {
      frame = null;
      if (animation) {
        const { startTime, duration, fromPosition, fromTarget, fromExpansion, to, toExpansion } = animation;
        const elapsed = Math.max(0, Math.min(1, (now - startTime) / duration));
        let cameraTime = elapsed;
        let partsTime = elapsed;
        // Separate zooming from translation so the parts slide from a fixed viewpoint.
        if (toExpansion > fromExpansion) {
          cameraTime = 2 * elapsed;
          partsTime = 2 * elapsed - 1;
        } else if (toExpansion < fromExpansion) {
          cameraTime = 2 * elapsed - 1;
          partsTime = 2 * elapsed;
        }
        const cameraProgress = THREE.MathUtils.smoothstep(cameraTime, 0, 1);
        const partsProgress = THREE.MathUtils.smoothstep(partsTime, 0, 1);
        camera.position.lerpVectors(fromPosition, to.position, cameraProgress);
        controls.target.lerpVectors(fromTarget, to.target, cameraProgress);
        expansion = THREE.MathUtils.lerp(fromExpansion, toExpansion, partsProgress);
        if (elapsed === 1) { animation = null; controls.enabled = true; }
      }
      const opacity = 1 - .95 * expansion;
      assembledFingertip.visible = expansion < .01;
      explodedFingertip.visible = !assembledFingertip.visible;
      const wiring = currentView === 'wiring' && assembledFingertip.visible;
      for (const { material, fadeOnExplode, electrical } of fadingMaterials) {
        let alpha = fadeOnExplode ? opacity : 1;
        if (wiring && !electrical) alpha = .085;
        const dimmed = alpha < .999;
        if (material.transparent !== dimmed) { material.transparent = dimmed; material.needsUpdate = true; }
        material.opacity = alpha;
        material.depthWrite = !dimmed;
      }
      for (const part of explodeParts) {
        part.group.position.x = part.assembledX + part.offsetX * expansion;
      }
      collectionScene.visible = currentView === 'overview' || currentView === 'phone';
      wifiMarkers.visible = currentView === 'phone';
      camera.lookAt(controls.target);
      renderer.render(scene, camera);
      const showLabels = wiring || (currentView === 'fingertip' && expansion === 1);
      for (const [view, group] of Object.entries(calloutGroups)) {
        group.layer.hidden = !showLabels || view !== currentView || !!animation;
        if (group.layer.hidden) continue;
        const width = stage.clientWidth, height = stage.clientHeight;
        const entries = measureCallouts(group.labels, width, height);
        if (view === 'wiring') placeWiringLabels(entries, width, height);
        else placeFingertipLabels(entries, width, height);
      }
      if (!hotspots.hidden) {
        hotspots.querySelectorAll('button').forEach(button => {
          const { anchor, offset } = pins[button.dataset.hotspot];
          placeLabel(button, anchor, offset);
        });
      }
      if (animation) invalidate();
    }
    function invalidate() {
      if (frame === null) frame = requestAnimationFrame(render);
    }
    function setView(name, immediate = false) {
      currentView = name;
      root.dataset.view = name;
      const view = views[name];
      const to = cameraPose(view);
      const toExpansion = name === 'fingertip' ? 1 : 0;
      const animate = !immediate && !reducedMotion.matches;
      if (animate) {
        animation = {
          startTime: performance.now(), duration: expansion === toExpansion ? 690 : 900, to, toExpansion,
          fromPosition: camera.position.clone(), fromTarget: controls.target.clone(), fromExpansion: expansion,
        };
      } else {
        animation = null;
        camera.position.copy(to.position);
        controls.target.copy(to.target);
        expansion = toExpansion;
      }
      controls.enabled = !animate;
      hotspots.hidden = name !== 'overview';
      document.getElementById('umi-view-text').textContent = view.text;
      viewButtons.forEach(button => button.setAttribute('aria-pressed', button.dataset.view === name));
      invalidate();
    }

    controls.addEventListener('change', invalidate);
    hotspots.addEventListener('click', event => {
      const button = event.target.closest('button[data-hotspot]');
      if (button) setView(button.dataset.hotspot);
    });
    root.querySelectorAll('button[data-view]').forEach(button => {
      button.disabled = false;
      button.addEventListener('click', () => setView(button.dataset.view));
    });
    renderer.domElement.addEventListener('pointerdown', event => {
      pointerDown = event.isPrimary ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null;
    });
    renderer.domElement.addEventListener('pointercancel', () => { pointerDown = null; });
    renderer.domElement.addEventListener('pointerup', event => {
      const down = pointerDown;
      pointerDown = null;
      if (animation || !down || down.id !== event.pointerId || event.button !== 0 || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
      picker.setFromCamera(pointer, camera);
      const hit = picker.intersectObject(rig, true).find(({ object }) => {
        if (currentView === 'wiring' && !wiringMeshes.has(object)) return false;
        for (let node = object; node; node = node.parent) if (!node.visible) return false;
        return true;
      });
      for (let item = hit?.object; item; item = item.parent) {
        if (item.userData.focus) { setView(item.userData.focus); break; }
      }
    });
    renderer.domElement.addEventListener('keydown', event => {
      if (event.key === 'Escape' || event.key === 'Home') { event.preventDefault(); setView('overview'); }
    });
    let lastWidth, lastHeight;
    new ResizeObserver(() => {
      const width = stage.clientWidth, height = stage.clientHeight;
      if (!width || !height || (width === lastWidth && height === lastHeight)) return;
      lastWidth = width;
      lastHeight = height;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      setView(currentView, true);
    }).observe(stage);
    status.hidden = true;
    footer.hidden = false;
    setView('overview', true);
    root.dataset.ready = 'true';
  } catch (error) {
    renderer?.dispose();
    renderer?.domElement.remove();
    stage.classList.add('is-fallback');
    status.textContent = '3D view unavailable in this browser.';
    console.warn('UMI viewer:', error.message);
  }
}

if (root) {
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      start();
    }, { rootMargin: '300px' });
    observer.observe(root);
  } else start();
}

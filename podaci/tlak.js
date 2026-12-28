#!/usr/bin/env node
'use strict';

const fs = require('fs');

const DATOTEKA = 'mjerenja.csv';
const ZAGLAVLJE = 'pacijent,datum,sistolicki,dijastolicki,puls';
const BROJ_ZADNJIH = 5;
const GRANICA_SISTOLICKI = 140;
const GRANICA_DIJASTOLICKI = 90;

const UPUTE = `Upotreba:
  node tlak.js dodaj <pacijent> <sistolicki> <dijastolicki> <puls> [datum]
  node tlak.js pregled <pacijent>

Primjeri:
  node tlak.js dodaj P-001 128 82 71
  node tlak.js dodaj P-001 145 92 80 2026-11-11
  node tlak.js pregled P-001`;

// Današnji datum po lokalnom vremenu (toISOString bi vratio UTC datum).
function danas() {
  const d = new Date();
  const mjesec = String(d.getMonth() + 1).padStart(2, '0');
  const dan = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mjesec}-${dan}`;
}

function provjeriPacijenta(tekst) {
  const oznaka = tekst.toUpperCase();
  if (!/^P-\d{3}$/.test(oznaka)) {
    throw new Error(`Oznaka pacijenta mora biti oblika P-001 (uneseno: "${tekst}").`);
  }
  return oznaka;
}

function provjeriBroj(tekst, naziv, min, max) {
  const broj = Number(tekst);
  if (!/^\d+$/.test(tekst) || broj < min || broj > max) {
    throw new Error(`${naziv} mora biti cijeli broj od ${min} do ${max} (uneseno: "${tekst}").`);
  }
  return broj;
}

function provjeriDatum(tekst) {
  const d = new Date(`${tekst}T00:00:00Z`);
  const ispravan = /^\d{4}-\d{2}-\d{2}$/.test(tekst)
      && !Number.isNaN(d.getTime())
      && d.toISOString().slice(0, 10) === tekst;
  if (!ispravan) {
    throw new Error(`Datum mora biti stvaran datum oblika GGGG-MM-DD (uneseno: "${tekst}").`);
  }
  if (tekst > danas()) {
    throw new Error(`Datum ne može biti u budućnosti (uneseno: "${tekst}").`);
  }
  return tekst;
}

// Dovoljno je da jedna od dviju vrijednosti dosegne granicu (npr. 150/80 ili 130/95).
function jePovisen(sistolicki, dijastolicki) {
  return Number(sistolicki) >= GRANICA_SISTOLICKI || Number(dijastolicki) >= GRANICA_DIJASTOLICKI;
}

// Vraća sadržaj datoteke, ili prazan tekst ako ona još ne postoji.
function procitaj() {
  if (!fs.existsSync(DATOTEKA)) return '';
  const sadrzaj = fs.readFileSync(DATOTEKA, 'utf8').replace(/^\uFEFF/, '');
  if (sadrzaj.trim() !== '' && sadrzaj.split(/\r?\n/)[0] !== ZAGLAVLJE) {
    throw new Error(`Datoteka ${DATOTEKA} nema očekivano zaglavlje: ${ZAGLAVLJE}`);
  }
  return sadrzaj;
}

function dodaj(args) {
  if (args.length < 4 || args.length > 5) {
    throw new Error(`Naredba "dodaj" traži 4 ili 5 podataka.\n\n${UPUTE}`);
  }

  const pacijent = provjeriPacijenta(args[0]);
  const sistolicki = provjeriBroj(args[1], 'Sistolički tlak', 50, 300);
  const dijastolicki = provjeriBroj(args[2], 'Dijastolički tlak', 30, 200);
  const puls = provjeriBroj(args[3], 'Puls', 30, 250);
  const datum = args[4] === undefined ? danas() : provjeriDatum(args[4]);

  if (sistolicki <= dijastolicki) {
    throw new Error('Sistolički tlak mora biti veći od dijastoličkog.');
  }

  const redak = [pacijent, datum, sistolicki, dijastolicki, puls].join(',');
  const sadrzaj = procitaj();

  if (sadrzaj.trim() === '') {
    fs.writeFileSync(DATOTEKA, `${ZAGLAVLJE}\n${redak}\n`);
  } else {
    const prijelom = sadrzaj.endsWith('\n') ? '' : '\n';
    fs.appendFileSync(DATOTEKA, `${prijelom}${redak}\n`);
  }

  console.log(`Zapisano: ${pacijent}, ${datum}, tlak ${sistolicki}/${dijastolicki}, puls ${puls}`);

  if (jePovisen(sistolicki, dijastolicki)) {
    console.log(`UPOZORENJE: tlak je ${GRANICA_SISTOLICKI}/${GRANICA_DIJASTOLICKI} ili viši. Javite se liječniku.`);
  }
}

function pregled(args) {
  if (args.length !== 1) {
    throw new Error(`Naredba "pregled" traži oznaku pacijenta.\n\n${UPUTE}`);
  }
  const pacijent = provjeriPacijenta(args[0]);

  // Sortiranje je stabilno: mjerenja istog dana ostaju redom kojim su upisana.
  const mjerenja = procitaj()
      .split(/\r?\n/)
      .slice(1)
      .map((redak) => redak.split(','))
      .filter((polja) => polja[0] === pacijent)
      .sort((a, b) => a[1].localeCompare(b[1]))
      .slice(-BROJ_ZADNJIH);

  if (mjerenja.length === 0) {
    console.log(`Nema zapisanih mjerenja za pacijenta ${pacijent}.`);
    return;
  }

  console.log(`Zadnja mjerenja za ${pacijent} (najviše ${BROJ_ZADNJIH}, od starijeg prema novijem):\n`);
  console.log('Datum       Tlak     Puls');
  for (const [, datum, sis, dij, puls] of mjerenja) {
    const oznaka = jePovisen(sis, dij) ? '  (!)' : '';
    console.log(`${datum.padEnd(12)}${`${sis}/${dij}`.padEnd(9)}${puls}${oznaka}`);
  }

  if (mjerenja.some(([, , sis, dij]) => jePovisen(sis, dij))) {
    console.log(`\n(!) tlak ${GRANICA_SISTOLICKI}/${GRANICA_DIJASTOLICKI} ili viši. Javite se liječniku.`);
  }
}

function main() {
  const [naredba, ...args] = process.argv.slice(2);
  const naredbe = { dodaj, pregled };

  if (!Object.hasOwn(naredbe, naredba ?? '')) {
    console.error(UPUTE);
    process.exitCode = 1;
    return;
  }

  try {
    naredbe[naredba](args);
  } catch (greska) {
    console.error(`Greška: ${greska.message}`);
    process.exitCode = 1;
  }
}

main();
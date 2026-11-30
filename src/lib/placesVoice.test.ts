import { describe, expect, it } from 'vitest'
import { parsePlacesLocal } from './placesVoice'

describe('parsePlacesLocal', () => {
  it('lugares y transporte de una frase dicha', () => {
    const answer = parsePlacesLocal('Me muevo de mi casa a la escuela y al gym; a veces en camión, a veces en coche o en moto')
    expect(answer.places).toEqual([
      { name: 'Casa', kind: 'casa' },
      { name: 'Escuela', kind: 'escuela' },
      { name: 'Gimnasio', kind: 'gimnasio' },
    ])
    expect(answer.transport).toEqual(['transporte', 'coche', 'moto'])
  })

  it('«casa de mi abuela» no se vuelve también «Casa»', () => {
    expect(parsePlacesLocal('voy a casa de mi abuela caminando').places).toEqual([{ name: 'Casa de mi Abuela', kind: 'otro' }])
  })

  it('metro, uber y bici', () => {
    expect(parsePlacesLocal('uso el metro, uber y la bici').transport).toEqual(['transporte', 'coche', 'bici'])
  })
})

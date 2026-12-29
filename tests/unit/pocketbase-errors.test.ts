import {
  formatMealLogPayload,
  formatPocketBaseError,
  patchZeroRequiredMacroFields,
} from '../../frontend/src/lib/types'

describe('formatPocketBaseError', () => {
  it('extracts field error message from PocketBase ClientResponseError data.data', () => {
    const err = {
      status: 400,
      message: 'Failed to create record.',
      data: {
        code: 400,
        message: 'Failed to create record.',
        data: {
          protein_g: {
            code: 'validation_required',
            message: 'Cannot be blank.',
          },
        },
      },
    }

    expect(formatPocketBaseError(err, 'Fallback')).toBe('protein_g: Cannot be blank.')
  })

  it('joins multiple field errors with semicolon', () => {
    const err = {
      status: 400,
      data: {
        code: 400,
        message: 'Failed to create record.',
        data: {
          calories_per_100g: {
            code: 'validation_required',
            message: 'Cannot be blank.',
          },
          protein_per_100g: {
            code: 'validation_required',
            message: 'Cannot be blank.',
          },
        },
      },
    }

    expect(formatPocketBaseError(err)).toBe(
      'calories_per_100g: Cannot be blank.; protein_per_100g: Cannot be blank.'
    )
  })

  it('reads response.data fallback shape', () => {
    const err = {
      response: {
        code: 400,
        message: 'Failed to create record.',
        data: {
          amount_g: {
            code: 'validation_min_number_constraint',
            message: 'Must be larger than 1.',
          },
        },
      },
    }

    expect(formatPocketBaseError(err)).toBe('amount_g: Must be larger than 1.')
  })

  it('falls back to Error.message or supplied fallback string', () => {
    expect(formatPocketBaseError(new Error('Network offline'), 'Fallback')).toBe('Network offline')
    expect(formatPocketBaseError(null, 'Custom fallback')).toBe('Custom fallback')
  })
})

describe('patchZeroRequiredMacroFields', () => {
  it('patches offending zero protein_g on Honey meal log payload', () => {
    const payload: Record<string, unknown> = {
      user: 'u1',
      date: '2026-12-28 00:00:00',
      meal_slot: 'breakfast',
      amount_g: 15.2,
      calories: 46.2,
      protein_g: 0,
      carbs_g: 12.4,
      fat_g: 0,
    }
    const err = {
      status: 400,
      data: {
        code: 400,
        message: 'Failed to create record.',
        data: {
          protein_g: {
            code: 'validation_required',
            message: 'Cannot be blank.',
          },
        },
      },
    }

    const patched = patchZeroRequiredMacroFields(payload, err)
    expect(patched).not.toBeNull()
    expect(patched?.protein_g).toBe(0.001)
    expect(patched?.calories).toBe(46.2)
    expect(patched?.carbs_g).toBe(12.4)
    expect(patched?.fat_g).toBe(0)
    expect(patched?.amount_g).toBe(15.2)
    // Original payload must remain unmutated
    expect(payload.protein_g).toBe(0)
  })

  it('patches multiple zero food_items fields when both reject validation_required', () => {
    const payload: Record<string, unknown> = {
      created_by: 'u1',
      name: 'Sparkling Water',
      calories_per_100g: 0,
      protein_per_100g: 0,
      carbs_per_100g: 0,
      fat_per_100g: 0,
    }
    const err = {
      status: 400,
      response: {
        code: 400,
        data: {
          calories_per_100g: { code: 'validation_required', message: 'Cannot be blank.' },
          protein_per_100g: { code: 'validation_required', message: 'Cannot be blank.' },
        },
      },
    }

    const patched = patchZeroRequiredMacroFields(payload, err)
    expect(patched).not.toBeNull()
    expect(patched?.calories_per_100g).toBe(0.001)
    expect(patched?.protein_per_100g).toBe(0.001)
    expect(patched?.carbs_per_100g).toBe(0)
    expect(patched?.fat_per_100g).toBe(0)
  })

  it('returns null for non-validation_required errors', () => {
    const payload: Record<string, unknown> = { protein_g: 0 }
    const err = {
      status: 400,
      data: {
        code: 400,
        data: {
          protein_g: { code: 'validation_max_number', message: 'Too large.' },
        },
      },
    }

    expect(patchZeroRequiredMacroFields(payload, err)).toBeNull()
  })

  it('returns null for non-macro fields', () => {
    const payload: Record<string, unknown> = { user: 0 }
    const err = {
      status: 400,
      data: {
        code: 400,
        data: {
          user: { code: 'validation_required', message: 'Cannot be blank.' },
        },
      },
    }

    expect(patchZeroRequiredMacroFields(payload, err)).toBeNull()
  })

  it('returns null when offending macro field is not zero', () => {
    const payload: Record<string, unknown> = { protein_g: 12.5 }
    const err = {
      status: 400,
      data: {
        code: 400,
        data: {
          protein_g: { code: 'validation_required', message: 'Cannot be blank.' },
        },
      },
    }

    expect(patchZeroRequiredMacroFields(payload, err)).toBeNull()
  })
})

describe('formatMealLogPayload decimal & zero preservation', () => {
  it('preserves decimal grams/macros and exact zero protein/fat', () => {
    const payload = formatMealLogPayload({
      user: 'u1',
      date: '2026-12-28 00:00:00',
      meal_slot: 'breakfast',
      amount_g: 15.2,
      calories: 46.2,
      protein_g: 0,
      carbs_g: 81.5,
      fat_g: 0,
      quick_add_name: 'Honey',
    })

    expect(payload.amount_g).toBe(15.2)
    expect(payload.calories).toBe(46.2)
    expect(payload.protein_g).toBe(0)
    expect(payload.carbs_g).toBe(81.5)
    expect(payload.fat_g).toBe(0)
    expect(payload.quick_add_name).toBe('Honey')
  })
})

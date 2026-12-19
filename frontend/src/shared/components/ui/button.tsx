import * as React from 'react'
import type { VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'

import { cn } from '@/shared/lib/utils'
import { buttonVariants } from './button-variants'
import { vahanButtonVariants } from './vahan-button-variants'

type ButtonBase = React.ComponentProps<'button'> & { asChild?: boolean }
type DefaultButtonProps = ButtonBase & VariantProps<typeof buttonVariants> & { appearance?: 'default' }
export type VahanButtonProps = ButtonBase & VariantProps<typeof vahanButtonVariants> & { appearance: 'vahan' }

function Button(options: DefaultButtonProps | VahanButtonProps) {
  const { appearance, className, variant = 'default', size = 'default', asChild = false, ...props } = options
  const Comp = asChild ? Slot.Root : 'button'
  const style = appearance === 'vahan'
    ? vahanButtonVariants({ variant: options.variant, size: options.size })
    : buttonVariants({ variant: options.variant, size: options.size })

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(style, className)}
      {...props}
    />
  )
}

export { Button }
